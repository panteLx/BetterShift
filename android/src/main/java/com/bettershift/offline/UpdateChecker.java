package com.bettershift.offline;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Looks for a newer, stably signed APK published on the official GitHub releases. */
public final class UpdateChecker {
    private static final String API =
        "https://api.github.com/repos/panteLx/BetterShift/releases?per_page=30";
    private static final String DOWNLOAD_PREFIX =
        "https://github.com/panteLx/BetterShift/releases/download/";

    public static final class Update {
        public final String releaseName, downloadUrl;
        public final int versionCode;
        Update(String title, String url, int code) {
            releaseName = title;
            downloadUrl = url;
            versionCode = code;
        }
    }

    private static String read(String url, int limit) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(9000);
        c.setReadTimeout(9000);
        c.setRequestProperty("User-Agent", "BetterShift-Android");
        c.setRequestProperty("Accept", "application/vnd.github+json");
        try {
            if (c.getResponseCode() != 200)
                throw new Exception("GitHub update check unavailable (HTTP " + c.getResponseCode() + ")");
            ByteArrayOutputStream data = new ByteArrayOutputStream();
            try (InputStream input = c.getInputStream()) {
                byte[] chunk = new byte[4096];
                int n;
                while ((n = input.read(chunk)) != -1) {
                    if (data.size() + n > limit) throw new Exception("Update metadata too large");
                    data.write(chunk, 0, n);
                }
            }
            return data.toString("UTF-8");
        } finally { c.disconnect(); }
    }

    private static int installedCode(Context context) throws PackageManager.NameNotFoundException {
        PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
        return android.os.Build.VERSION.SDK_INT >= 28
            ? (int) info.getLongVersionCode()
            : info.versionCode;
    }

    public static Update check(Context context) throws Exception {
        int current = installedCode(context);
        Update best = null;
        JSONArray releases = new JSONArray(read(API, 800_000));
        for (int i = 0; i < releases.length(); i++) {
            JSONObject rel = releases.optJSONObject(i);
            if (rel == null || rel.optBoolean("draft")) continue;
            String apk = null, versionFile = null;
            JSONArray assets = rel.optJSONArray("assets");
            if (assets == null) continue;
            for (int j = 0; j < assets.length(); j++) {
                JSONObject a = assets.optJSONObject(j);
                if (a == null) continue;
                String name = a.optString("name");
                String uri = a.optString("browser_download_url");
                if (!uri.startsWith(DOWNLOAD_PREFIX)) continue;
                if ("BetterShift-Android-signed.apk".equals(name)) apk = uri;
                if ("BetterShift-Android-version.txt".equals(name)) versionFile = uri;
            }
            if (apk == null || versionFile == null) continue;
            String versionText = read(versionFile, 100).trim();
            if (!versionText.matches("[0-9]{1,10}")) continue;
            int code;
            try { code = Integer.parseInt(versionText); }
            catch (NumberFormatException ignored) { continue; }
            if (code > current && (best == null || code > best.versionCode)) {
                best = new Update(rel.optString("name", "BetterShift Android"), apk, code);
            }
        }
        return best;
    }
}
