package com.bettershift.offline;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.view.ViewGroup;

/** Sign in through the instance itself so Better Auth can set its session cookie. */
public final class LoginActivity extends Activity {
    private WebView browser;

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        String base = getIntent().getStringExtra("base");
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        TextView guidance = new TextView(this);
        guidance.setText("Sign in to your BetterShift instance, then tap Done. Email/password works best; some OAuth providers block embedded browsers.");
        guidance.setPadding(16, 16, 16, 16);
        root.addView(guidance);
        Button done = new Button(this);
        done.setText("Done – return to offline app");
        root.addView(done);
        browser = new WebView(this);
        browser.getSettings().setJavaScriptEnabled(true);
        browser.getSettings().setDomStorageEnabled(true);
        browser.getSettings().setAllowFileAccess(false);
        browser.getSettings().setAllowContentAccess(false);
        browser.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(browser, true);
        browser.setWebViewClient(new WebViewClient());
        root.addView(browser, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);
        done.setOnClickListener(v -> {
            CookieManager.getInstance().flush();
            setResult(RESULT_OK);
            finish();
        });
        if (base != null) browser.loadUrl(base + "/login");
    }

    @Override public void onBackPressed() {
        if (browser != null && browser.canGoBack()) browser.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (browser != null) { browser.destroy(); browser = null; }
        super.onDestroy();
    }
}
