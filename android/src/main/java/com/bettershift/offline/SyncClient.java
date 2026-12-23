package com.bettershift.offline;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;

/** Authenticated synchronization against the existing BetterShift API. */
public final class SyncClient {
    private static final Object SYNC_LOCK = new Object();
    private final String base;
    private final OfflineStore store;
    private final SharedPreferences preferences;

    public SyncClient(String base, OfflineStore store, SharedPreferences preferences) {
        this.base = base;
        this.store = store;
        this.preferences = preferences;
    }

    private static String escape(String part) throws Exception {
        return URLEncoder.encode(part, "UTF-8");
    }

    private JSONObject requestObject(String method, String path, JSONObject body) throws Exception {
        String raw = request(method, path, body);
        return new JSONObject(raw);
    }

    private JSONArray requestArray(String path) throws Exception {
        return new JSONArray(request("GET", path, null));
    }

    private String request(String method, String path, JSONObject body) throws Exception {
        URL url = new URL(base + path);
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(12000);
        connection.setReadTimeout(20000);
        connection.setRequestMethod(method);
        connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("Cache-Control", "no-cache");
        String cookie = CookieManager.getInstance().getCookie(base);
        if (cookie != null && !cookie.isEmpty()) connection.setRequestProperty("Cookie", cookie);
        if (body != null) {
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json");
            try (OutputStream output = connection.getOutputStream()) {
                output.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
        }
        try {
            int status = connection.getResponseCode();
            InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            if (stream != null) {
                try (InputStream in = stream) {
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = in.read(buffer)) != -1) {
                        if (bytes.size() + count > 15_000_000) throw new Exception("Server response is too large");
                        bytes.write(buffer, 0, count);
                    }
                }
            }
            String response = bytes.toString("UTF-8");
            if (status < 200 || status >= 300) {
                String msg = response.length() > 220 ? response.substring(0, 220) : response;
                try { msg = new JSONObject(response).optString("error", msg); } catch (JSONException ignored) { }
                throw new ApiError(status, "HTTP " + status + " at " + path + ": " + msg);
            }
            return response;
        } finally { connection.disconnect(); }
    }

    public static final class ApiError extends Exception {
        public final int status;
        ApiError(int status, String message) { super(message); this.status = status; }
    }

    private static JSONObject payload(JSONObject raw) throws JSONException {
        JSONObject p = new JSONObject();
        String[] allowed = {
            "calendarId", "date", "title", "startTime", "endTime",
            "color", "notes", "presetId", "isAllDay", "isSecondary",
            "signupCapacity"
        };
        for (String key : allowed) if (raw.has(key) && !raw.isNull(key)) p.put(key, raw.get(key));
        // Avoid erasing unedited split segments or custom fields on PUT.
        // New shifts can explicitly provide these values.
        return p;
    }

    public String sync() throws Exception {
        synchronized (SYNC_LOCK) { return syncLocked(); }
    }

    private JSONObject mobileSession() throws Exception {
        try {
            return requestObject("GET", "/api/auth/mobile-session", null);
        } catch (ApiError e) {
            if (e.status != 404) throw e;
        }
        String raw = request("GET", "/api/auth/get-session", null);
        if ("null".equals(raw.trim()) || raw.trim().isEmpty()) {
            throw new Exception("Legacy server: sign in first. Anonymous legacy servers are not yet supported.");
        }
        JSONObject legacy = new JSONObject(raw);
        JSONObject user = legacy.optJSONObject("user");
        String id = user == null ? "" : user.optString("id", "");
        if (id.isEmpty()) throw new Exception("Legacy server: sign in to verify your account");
        return new JSONObject().put("authenticated", true).put("accountId", id);
    }

    private String syncLocked() throws Exception {
        JSONObject session = mobileSession();
        if (!session.optBoolean("authenticated", false)) throw new Exception("Please sign in to BetterShift before syncing");
        String identity = base + "|" + session.optString("accountId", "");
        String prior = preferences.getString("accountKey", "");
        if (identity.endsWith("|") || (!prior.isEmpty() && !prior.equals(identity))) {
            throw new Exception("Account mismatch. Sign back in with the original account. Offline edits are safe.");
        }
        // Do not replace cached data from a different identity.
        if (prior.isEmpty()) preferences.edit().putString("accountKey", identity).apply();

        JSONArray calendars = requestArray("/api/calendars");
        store.saveCalendars(calendars);

        int uploaded = 0;
        int conflicts = 0;
        List<OfflineStore.Pending> queue = store.pending();
        for (OfflineStore.Pending item : queue) {
            if (!item.status.isEmpty()) { conflicts++; continue; }
            try {
                if ("create".equals(item.operation)) {
                    JSONObject result = requestObject("POST", "/api/shifts", payload(item.data));
                    store.synced(item, result);
                } else {
                    JSONObject current = requestObject("GET", "/api/shifts/" + escape(item.id), null);
                    if (!current.optString("updatedAt").equals(item.baseUpdated)) {
                        store.conflict(item.id, "Changed on server since last download");
                        conflicts++;
                        continue;
                    }
                    if ("update".equals(item.operation)) {
                        JSONObject result = requestObject("PUT", "/api/shifts/" + escape(item.id), payload(item.data));
                        store.synced(item, result);
                    } else if ("delete".equals(item.operation)) {
                        requestObject("DELETE", "/api/shifts/" + escape(item.id), null);
                        store.synced(item, null);
                    }
                }
                uploaded++;
            } catch (ApiError error) {
                if (error.status == 400 || error.status == 403 || error.status == 404 || error.status == 409) {
                    store.conflict(item.id, error.getMessage());
                    conflicts++;
                } else throw error;
            }
        }

        // Signups are independent of shift editing: replay the user's desired final
        // membership state. Read-before-write makes retries safe if the previous
        // response was lost and prevents duplicate POSTs (HTTP 409).
        int signupApplied = 0;
        int signupConflicts = 0;
        for (OfflineStore.PendingSignup pending : store.pendingSignups()) {
            if (!pending.status.isEmpty()) { signupConflicts++; continue; }
            try {
                String path = "/api/shifts/" + escape(pending.shiftId) + "/signups";
                JSONArray members = requestArray(path);
                boolean alreadyMember = false;
                for (int i = 0; i < members.length(); i++) {
                    JSONObject member = members.optJSONObject(i);
                    if (member != null && pending.userId.equals(member.optString("id"))) {
                        alreadyMember = true;
                        break;
                    }
                }
                if (alreadyMember != pending.desired) {
                    if (pending.desired) {
                        // Only the current user may queue self-signups on this client.
                        if (!pending.userId.equals(session.optString("accountId"))) {
                            store.signupConflict(pending.shiftId, pending.userId, "Account changed");
                            signupConflicts++;
                            continue;
                        }
                        request("POST", path, new JSONObject());
                    } else {
                        request("DELETE", path + "/" + escape(pending.userId), null);
                    }
                }
                store.signupSynced(pending.shiftId, pending.userId);
                signupApplied++;
            } catch (ApiError e) {
                if (e.status == 400 || e.status == 401 || e.status == 403 || e.status == 404 || e.status == 409) {
                    store.signupConflict(pending.shiftId, pending.userId, e.getMessage());
                    signupConflicts++;
                } else throw e;
            }
        }

        int downloads = 0;
        for (int i = 0; i < calendars.length(); i++) {
            JSONObject calendar = calendars.getJSONObject(i);
            JSONArray caps = calendar.optJSONArray("capabilities");
            if (caps == null || !contains(caps, "viewShifts")) continue;
            String id = calendar.getString("id");
            JSONArray shifts = requestArray("/api/shifts?calendarId=" + escape(id));
            JSONArray presets = requestArray("/api/presets?calendarId=" + escape(id));
            store.saveCalendarData(id, shifts, presets);
            downloads += shifts.length();
        }
        return "Synced " + uploaded + " shifts and " + signupApplied + " signup changes; downloaded " + downloads + " shifts. " + (conflicts + signupConflicts) + " conflicts. " + store.pendingCount() + " queued.";
    }

    private static boolean contains(JSONArray arr, String needle) {
        for (int i = 0; i < arr.length(); i++) if (needle.equals(arr.optString(i))) return true;
        return false;
    }

    public String currentVersion(String shiftId) throws Exception {
        JSONObject row = requestObject("GET", "/api/shifts/" + escape(shiftId), null);
        return row.optString("updatedAt");
    }
}
