package com.bettershift.offline;

import android.content.Context;
import android.net.Uri;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.json.JSONObject;

/** Stores only the original dashboard HTML and same-origin static assets.
 * API data and offline mutations are handled by the document-start script.
 * Never caches redirects, login pages, administrative pages or API responses.
 */
final class WebResourceCache {
    private final File directory;
    private final Uri origin;
    private static final long MAX_FILE = 20L * 1024 * 1024;
    private static final long MAX_CACHE = 120L * 1024 * 1024;

    WebResourceCache(Context context, String base) {
        origin = Uri.parse(base);
        directory = new File(context.getFilesDir(), "web-shell/" + digest(base));
        directory.mkdirs();
    }

    boolean sameOrigin(Uri uri) {
        return Objects.equals(origin.getScheme(), uri.getScheme())
            && Objects.equals(origin.getHost(), uri.getHost())
            && origin.getPort() == uri.getPort();
    }

    private static String digest(String key) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8));
            StringBuilder result = new StringBuilder();
            for (byte b : hash) result.append(String.format(Locale.ROOT, "%02x", b & 255));
            return result.toString();
        } catch (Exception e) { throw new IllegalStateException(e); }
    }

    boolean hasDashboard() { return new File(directory, digest("/") + ".cache").isFile(); }

    private boolean cacheable(WebResourceRequest request) {
        Uri u = request.getUrl();
        String p = u.getPath();
        if (!sameOrigin(u) || !"GET".equals(request.getMethod()) || p == null) return false;
        if (request.isForMainFrame()) return "/".equals(p);
        return p.startsWith("/_next/static/") || p.startsWith("/android/")
            || p.startsWith("/ios/") || p.equals("/favicon.ico") || p.equals("/manifest.json");
    }

    private static String header(Map<String, String> values, String key) {
        for (Map.Entry<String,String> pair : values.entrySet())
            if (key.equalsIgnoreCase(pair.getKey())) return pair.getValue();
        return "";
    }

    private static WebResourceResponse response(JSONObject record, InputStream stream) throws Exception {
        JSONObject object = record.getJSONObject("headers");
        Map<String,String> headers = new HashMap<>();
        Iterator<String> keys = object.keys();
        while (keys.hasNext()) { String k = keys.next(); headers.put(k, object.getString(k)); }
        return new WebResourceResponse(record.getString("mime"), record.optString("charset","UTF-8"),
            200, "OK", headers, stream);
    }

    private WebResourceResponse read(File file) {
        try {
            DataInputStream input = new DataInputStream(new BufferedInputStream(new FileInputStream(file)));
            try {
                int size = input.readInt();
                if (size <= 0 || size > 131072) throw new IOException("Invalid cache metadata");
                byte[] bytes = new byte[size]; input.readFully(bytes);
                JSONObject record = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
                file.setLastModified(System.currentTimeMillis());
                return response(record, input);
            } catch (Exception e) { input.close(); throw e; }
        } catch (Exception ignored) { return null; }
    }

    private synchronized void save(File file, JSONObject metadata, byte[] bytes) throws Exception {
        File temp = File.createTempFile("web-", ".tmp", directory);
        try {
            byte[] meta = metadata.toString().getBytes(StandardCharsets.UTF_8);
            try (DataOutputStream out = new DataOutputStream(new BufferedOutputStream(new FileOutputStream(temp)))) {
                out.writeInt(meta.length); out.write(meta); out.write(bytes);
            }
            if (!temp.renameTo(file)) throw new IOException("Cache write failed");
        } finally { temp.delete(); }
        File[] files = directory.listFiles((dir, name) -> name.endsWith(".cache"));
        if (files == null) return;
        long total = 0; for (File f : files) total += f.length();
        if (total > MAX_CACHE) {
            Arrays.sort(files, Comparator.comparingLong(File::lastModified));
            for (File f : files) {
                if (total <= MAX_CACHE) break;
                if (f.getName().equals(digest("/") + ".cache")) continue;
                long n = f.length(); if (f.delete()) total -= n;
            }
        }
    }

    WebResourceResponse intercept(WebResourceRequest request) {
        if (!cacheable(request)) return null;
        Uri uri = request.getUrl();
        boolean dashboard = request.isForMainFrame();
        // Don't reuse a previous root document for a different calendar URL.
        // Offline launch deliberately requests "/" only.
        String key = dashboard ? "/" : uri.toString();
        File file = new File(directory, digest(key) + ".cache");
        if (!dashboard && uri.getPath().startsWith("/_next/static/") && file.isFile()) {
            WebResourceResponse cached = read(file);
            if (cached != null) return cached;
        }
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection)new URL(uri.toString()).openConnection();
            connection.setConnectTimeout(3500); connection.setReadTimeout(7000);
            connection.setInstanceFollowRedirects(false);
            for (Map.Entry<String,String> h : request.getRequestHeaders().entrySet()) {
                String k = h.getKey();
                if (k.equalsIgnoreCase("Cookie") || k.equalsIgnoreCase("Accept-Encoding")
                    || k.equalsIgnoreCase("If-None-Match") || k.equalsIgnoreCase("If-Modified-Since")
                    || k.equalsIgnoreCase("Host") || k.equalsIgnoreCase("Connection")) continue;
                connection.setRequestProperty(k,h.getValue());
            }
            String cookie = CookieManager.getInstance().getCookie(uri.toString());
            if (cookie != null && !cookie.isEmpty()) connection.setRequestProperty("Cookie", cookie);
            connection.setRequestProperty("Accept-Encoding","identity");
            int status = connection.getResponseCode();
            // An actual HTTP error or redirect must be handled normally by the server/browser.
            // It must never be replaced with a stale authenticated dashboard.
            if (status == 502 || status == 503 || status == 504) return read(file);
            if (status != 200) return null;
            String type = connection.getContentType();
            if (type == null || (dashboard && !type.toLowerCase(Locale.ROOT).startsWith("text/html"))) return null;
            String encoding = connection.getContentEncoding();
            if (encoding != null && !encoding.equalsIgnoreCase("identity")) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = connection.getInputStream()) {
                byte[] buf = new byte[16384]; int n;
                while ((n = in.read(buf)) != -1) {
                    if (out.size() + n > MAX_FILE) return null;
                    out.write(buf,0,n);
                }
            }
            JSONObject headers = new JSONObject();
            for (Map.Entry<String,List<String>> entry : connection.getHeaderFields().entrySet()) {
                String k = entry.getKey();
                if (k == null || entry.getValue() == null) continue;
                if (k.equalsIgnoreCase("Set-Cookie")) {
                    for (String value : entry.getValue()) CookieManager.getInstance().setCookie(uri.toString(),value);
                    continue;
                }
                if (k.equalsIgnoreCase("Content-Length") || k.equalsIgnoreCase("Content-Encoding")
                    || k.equalsIgnoreCase("Transfer-Encoding") || k.equalsIgnoreCase("Connection")) continue;
                headers.put(k,String.join(", ",entry.getValue()));
            }
            String mime = type.split(";",2)[0].trim();
            String charset = "UTF-8";
            for (String part : type.split(";")) if (part.trim().toLowerCase(Locale.ROOT).startsWith("charset="))
                charset = part.trim().substring(8).replace("\"","");
            JSONObject metadata = new JSONObject().put("mime",mime).put("charset",charset).put("headers",headers);
            byte[] bytes = out.toByteArray();
            try { if (!dashboard || uri.getQuery() == null) save(file,metadata,bytes); }
            catch (Exception ignored) { /* Online browsing still works when disk is full. */ }
            return response(metadata,new ByteArrayInputStream(bytes));
        } catch (IOException networkError) {
            // TLS certificate errors are not a reason to use a cached dashboard.
            if (networkError instanceof javax.net.ssl.SSLException) return null;
            return read(file);
        } catch (Exception error) {
            return null;
        } finally { if (connection != null) connection.disconnect(); }
    }
}
