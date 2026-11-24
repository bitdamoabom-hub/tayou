package kr.co.tayou.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The widgets' ↻ button and the "dim old card" alarm. Not exported (the widget providers must be), so only our own PendingIntents reach it. */
public class WidgetActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        if (WidgetUpdater.ACTION_REFRESH.equals(i.getAction())) WidgetUpdater.refreshAll(c);
        else if (WidgetUpdater.ACTION_RENDER.equals(i.getAction())) WidgetUpdater.renderAll(c);
    }
}
