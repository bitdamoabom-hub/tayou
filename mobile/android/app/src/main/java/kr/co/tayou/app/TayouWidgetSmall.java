package kr.co.tayou.app;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

/** 2×1 home-screen widget: one place. Also receives ↻ and the "dim old card" redraw for both sizes. */
public class TayouWidgetSmall extends AppWidgetProvider {
    @Override
    public void onReceive(Context c, Intent i) {
        if (WidgetUpdater.ACTION_REFRESH.equals(i.getAction())) WidgetUpdater.refreshAll(c);
        else if (WidgetUpdater.ACTION_RENDER.equals(i.getAction())) WidgetUpdater.renderAll(c);
        else super.onReceive(c, i);
    }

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
