package kr.co.tayou.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** A path on the app's own site to open (from a widget tap). */
    static final String EXTRA_PATH = "kr.co.tayou.app.PATH";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetPlugin.class);
        super.onCreate(savedInstanceState);
    }

    // BridgeActivity calls this with the launch intent too, once the bridge exists.
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String path = intent == null ? null : intent.getStringExtra(EXTRA_PATH);
        // The activity is exported: only a same-site path, so another app can't point the WebView elsewhere.
        if (bridge == null || path == null || !path.startsWith("/") || path.startsWith("//")) return;
        intent.removeExtra(EXTRA_PATH);
        Uri app = Uri.parse(bridge.getAppUrl());
        String url = app.getScheme() + "://" + app.getAuthority() + path;
        bridge.getWebView().post(() -> bridge.getWebView().loadUrl(url));
    }
}
