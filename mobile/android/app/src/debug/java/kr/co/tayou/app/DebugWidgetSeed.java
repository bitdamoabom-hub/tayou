package kr.co.tayou.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Base64;
import java.nio.charset.StandardCharsets;

/**
 * Debug builds only: stand-in for the web app's TayouWidget.save while production lacks it.
 * adb shell am broadcast -n kr.co.tayou.app/.DebugWidgetSeed --es b64 "$(base64 -w0 sync.json)"
 */
public class DebugWidgetSeed extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String b64 = i.getStringExtra("b64");
        if (b64 == null) return;
        WidgetStore.saveSync(c, new String(Base64.decode(b64, Base64.DEFAULT), StandardCharsets.UTF_8));
        WidgetUpdater.refreshAll(c);
    }
}
