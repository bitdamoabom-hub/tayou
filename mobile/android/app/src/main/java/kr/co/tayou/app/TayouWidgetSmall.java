package kr.co.tayou.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

/** 2×1 home-screen widget: one place. ↻ and the dim redraw go to WidgetActionReceiver (this one is exported for the launcher). */
public class TayouWidgetSmall extends AppWidgetProvider {
    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        WidgetUpdater.renderAll(c);
        WidgetUpdater.refreshAll(c);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) {
        WidgetUpdater.renderAll(c); // resized: the 2×1 walk line comes and goes with the height
    }

    @Override
    public void onDeleted(Context c, int[] ids) {
        WidgetStore.forget(c, ids);
    }

    @Override
    public void onDisabled(Context c) {
        WidgetUpdater.stopIfNone(c);
    }
}
