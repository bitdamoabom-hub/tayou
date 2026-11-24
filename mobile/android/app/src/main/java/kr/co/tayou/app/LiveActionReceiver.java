package kr.co.tayou.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.webkit.CookieManager;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Lock-screen buttons (오늘은 쉬기, 그만 알리기, 놓쳤어요): calls the tayou API with the WebView's login cookie, without unlocking.
 * Not exported: only LiveNotifier's PendingIntents reach it, so the method and path in the extras are ours.
 */
public class LiveActionReceiver extends BroadcastReceiver {
    static final String METHOD = "method", PATH = "path", BODY = "body", DISMISS = "dismiss", DONE = "done", OPEN = "open";
    // goAsync gives a receiver about 10 s in all: connect + read must fit, with time left to post the note.
    private static final int CONNECT_MS = 4_000, READ_MS = 5_000;
    private static final ExecutorService NET = Executors.newSingleThreadExecutor();

    @Override
    public void onReceive(Context c, Intent i) {
        // CookieManager reads HttpOnly cookies too; read on the main thread where WebView expects it.
        String cookie = CookieManager.getInstance().getCookie(BuildConfig.API_BASE);
        String open = i.getStringExtra(OPEN);
        PendingResult done = goAsync();
        NET.execute(() -> {
            try {
                int status = cookie == null ? 401 : send(i.getStringExtra(METHOD), BuildConfig.API_BASE + i.getStringExtra(PATH), i.getStringExtra(BODY), cookie);
                if (status / 100 == 2) {
                    if (i.getBooleanExtra(DISMISS, false)) LiveNotifier.cancel(c);
                    if (i.getStringExtra(DONE) != null) LiveNotifier.note(c, i.getStringExtra(DONE), open);
                } else {
                    // Android 12+ won't let a notification button's receiver start the app, so a note does it on tap.
                    LiveNotifier.note(c, status == 401 ? "로그인이 필요해요. 눌러서 앱에서 해 주세요." : "안 됐어요. 눌러서 앱에서 해 주세요.", open);
                }
            } finally {
                done.finish();
            }
        });
    }

    /** HTTP status, or 0 when the request didn't go through. */
    private static int send(String method, String url, String body, String cookie) {
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(url).openConnection();
            h.setRequestMethod(method);
            h.setConnectTimeout(CONNECT_MS);
            h.setReadTimeout(READ_MS);
            h.setInstanceFollowRedirects(false); // the login cookie goes to the API only; a redirect counts as failure (note → app)
            h.setRequestProperty("Cookie", cookie);
            if (body != null) {
                h.setDoOutput(true);
                h.setRequestProperty("Content-Type", "application/json");
                try (OutputStream o = h.getOutputStream()) {
                    o.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            return h.getResponseCode();
        } catch (Exception e) {
            return 0;
        } finally {
            if (h != null) h.disconnect();
        }
    }
}
