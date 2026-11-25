package kr.co.tayou.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import java.util.Arrays;
import java.util.concurrent.TimeUnit;
import org.json.JSONException;
import org.json.JSONObject;

/** Refreshing and drawing every placed widget (both sizes). Task 7's lock-screen push handler calls refreshAll too. */
public final class WidgetUpdater {
    static final String ACTION_REFRESH = "kr.co.tayou.app.WIDGET_REFRESH";
    static final String ACTION_RENDER = "kr.co.tayou.app.WIDGET_RENDER";
    private static final String PERIODIC = "tayou-widget-15m", NOW = "tayou-widget-now";

    private WidgetUpdater() {}

    /** Fetch fresh cards for every widget now and keep the 15-minute refresh going. Any thread. */
    public static void refreshAll(Context c) {
        if (ids(c).length == 0) return;
        WorkManager wm = WorkManager.getInstance(c);
        Constraints net = new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();
        // KEEP: the periodic work is always pending while widgets exist, which also avoids WorkManager's
        // "no work left → component toggled → APPWIDGET_UPDATE → enqueue" loop with widget providers.
        wm.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.KEEP,
            new PeriodicWorkRequest.Builder(WidgetRefreshWorker.class, 15, TimeUnit.MINUTES).setConstraints(net).build());
        wm.enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, new OneTimeWorkRequest.Builder(WidgetRefreshWorker.class).setConstraints(net).build());
    }

    static void stopIfNone(Context c) {
        if (ids(c).length == 0) WorkManager.getInstance(c).cancelUniqueWork(PERIODIC);
    }

    /** Every placed widget, oldest first (with plans on, the oldest one is the free one). */
    static int[] ids(Context c) {
        int[] s = smallIds(c), l = AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, TayouWidgetLarge.class));
        int[] all = Arrays.copyOf(s, s.length + l.length);
        System.arraycopy(l, 0, all, s.length, l.length);
        Arrays.sort(all);
        return all;
    }

    static int[] smallIds(Context c) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, TayouWidgetSmall.class));
    }

    static boolean isSmall(int[] small, int id) {
        for (int s : small) if (s == id) return true;
        return false;
    }

    /** Free plan with plans on: only the oldest widget shows arrivals, the rest a "subscribe" card. */
    static boolean locked(String sync, int[] all, int id) {
        if (sync == null || all.length == 0 || all[0] == id) return false;
        try {
            JSONObject s = new JSONObject(sync);
            return s.optBoolean("plansOn") && "free".equals(s.optString("plan"));
        } catch (JSONException e) {
            return false;
        }
    }

    /** Draw every widget from the stored cards (no network): cards fetched over 2 minutes ago come out dimmed. */
    static void renderAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        String sync = WidgetStore.sync(c);
        int[] all = ids(c), small = smallIds(c);
        long now = System.currentTimeMillis();
        for (int id : all) {
            boolean isSmall = isSmall(small, id);
            Bundle o = m.getAppWidgetOptions(id);
            // A 2×1 too short for the walk line drops it first (spec 0); unknown height counts as short.
            boolean roomy = !isSmall || o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0) >= 100;
            // Portrait width; a 2-cell 2×1 (~180dp) has no room for the chip beside "08:12 도착".
            boolean wide = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0) >= 220;
            m.updateAppWidget(id, WidgetRender.build(c, id, isSmall, locked(sync, all, id), sync != null, WidgetStore.card(c, id), roomy, wide, now));
        }
    }

    /** Redraw from storage shortly after the 2-minute mark so fresh-looking times don't outlive their reference time. */
    static void scheduleDim(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        // Inexact and non-waking: it only matters once the screen is on.
        am.set(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + 125_000, broadcast(c, ACTION_RENDER));
    }

    static PendingIntent broadcast(Context c, String action) {
        Intent i = new Intent(c, WidgetActionReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
