package kr.co.tayou.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Base64;
import java.nio.charset.StandardCharsets;

/**
 * Debug builds only: feeds a LivePayload JSON to the same handler as FCM (no google-services.json yet).
 * adb shell am broadcast -n kr.co.tayou.app/.DebugLivePush --es b64 "$(base64 -w0 live.json)"
 */
public class DebugLivePush extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String b64 = i.getStringExtra("b64");
        if (b64 == null) return;
        LiveNotifier.handle(c, new String(Base64.decode(b64, Base64.DEFAULT), StandardCharsets.UTF_8));
    }
}
