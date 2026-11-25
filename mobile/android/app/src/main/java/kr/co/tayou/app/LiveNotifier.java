package kr.co.tayou.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;
import androidx.core.app.NotificationCompat;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The one lock-screen notification (tag "live") drawn from a LivePayload (lib/live.ts): waiting, riding, or gone on `end`.
 * Updates are silent on tayou_live (default importance, no sound or vibration: a low-importance channel shows only as an icon on the
 * Pixel lock screen); a payload with `ring` re-posts the same notification on tayou_alert so it sounds once.
 */
final class LiveNotifier {
    static final String TAG = "live";
    static final int ID = 1;
    private static final String NOTE_TAG = "live-note";
    private static final String LIVE_CHANNEL = "tayou_live", ALERT_CHANNEL = "tayou_alert";
    private static final String PREFS = "tayou_live";

    private LiveNotifier() {}

    /** A `payload` data field from FCM (or the debug receiver). Any thread. */
    static void handle(Context c, String json) {
        JSONObject p = null;
        try {
            p = new JSONObject(json);
            long at = p.getLong("at"), now = System.currentTimeMillis();
            String kind = p.getString("kind");
            SharedPreferences sp = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            long last = sp.getLong("at", 0);
            LiveState.Action a = LiveState.action(last, at, now, p.optJSONObject("ring") != null, "end".equals(kind));
            if (a == LiveState.Action.DROP) return;
            if (at > last) sp.edit().putLong("at", at).apply();
            if (a == LiveState.Action.BASIC) { // an older ring: a newer card is up, but the alert must still sound
                basic(c, p.getJSONObject("ring").optString("message", "지금 나가세요"));
                return;
            }
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            if (a == LiveState.Action.CANCEL) {
                nm.cancel(TAG, ID);
            } else {
                channels(c, nm);
                nm.notify(TAG, ID, "ride".equals(kind) ? ride(c, p, at) : waiting(c, p, at, now));
            }
        } catch (Exception e) {
            // A sounding alert now depends on this code (spec 3): never lose it, even if drawing failed.
            JSONObject ring = p == null ? null : p.optJSONObject("ring");
            if (ring != null) basic(c, ring.optString("message", "지금 나가세요"));
            return;
        }
        // Outside the try above: a widget failure after a ring was posted must not post the fallback and sound a second time.
        try {
            if (!"ride".equals(p.optString("kind"))) WidgetUpdater.refreshAll(c);
        } catch (Exception ignored) {
            // the widgets refresh on their own 15-minute schedule
        }
    }

    private static Notification waiting(Context c, JSONObject p, long at, long now) throws Exception {
        JSONArray items = p.getJSONArray("items");
        JSONObject top = items.getJSONObject(0);
        boolean subway = "subway".equals(top.optString("mode"));
        String message = message(p);
        RemoteViews small = waitView(c, items, at, now, message, false), big = waitView(c, items, at, now, message, true);

        String page = LiveState.page(top.optString("url", null), subway);
        NotificationCompat.Builder b = base(c, p, page)
            .setSubText(top.optString("label") + " · " + top.optString("place"))
            .setContentTitle(top.optString("label") + " " + LiveState.hhmm(top.getLong("arriveAt")) + " 도착")
            .setContentText(message != null ? message : WidgetRender.position(top, subway))
            .setCustomContentView(small).setCustomBigContentView(big);
        // 탔어요: the ride APIs need my stop to get off at, which the push doesn't carry, so the top line's page (its 탔어요 sheet) asks for it.
        b.addAction(0, "✓ 탔어요", open(c, 1, page));
        JSONObject ref = top.optJSONObject("ref");
        String rest = ref == null ? null
            // a routine leg rests through its set, so the whole routine (and its paused_on) skips today
            : !ref.isNull("setNo") ? "/api/routines/sets/" + ref.getLong("setNo")
            : !ref.isNull("alertId") ? "/api/alerts/" + ref.getLong("alertId")
            : !ref.isNull("subwayAlertId") ? "/api/subway/alerts/" + ref.getLong("subwayAlertId") : null;
        if (rest != null) {
            String body = rest.startsWith("/api/routines/") ? "{\"pause\":true}" : "{\"restToday\":true}";
            b.addAction(0, "🕐 오늘은 쉬기", call(c, 2, "PATCH", rest, body, true, null, path(subway)));
        }
        JSONObject again = p.optJSONObject("ring") == null ? null : p.getJSONObject("ring").optJSONObject("again");
        if (again != null) {
            JSONObject plate = new JSONObject().put("plate", again.isNull("plate") ? JSONObject.NULL : again.getString("plate"));
            b.addAction(0, "놓쳤어요", call(c, 3, "POST", "/api/alerts/" + again.getLong("id") + "/again", plate.toString(), false,
                "1시간 안에 오는 다음 버스를 지켜볼게요.", path(false)));
        }
        return b.build();
    }

    /** Collapsed: time + countdown and the position line (the ring message takes the time row). Expanded: everything. */
    private static RemoteViews waitView(Context c, JSONArray items, long at, long now, String message, boolean big) throws Exception {
        JSONObject top = items.getJSONObject(0);
        boolean subway = "subway".equals(top.optString("mode"));
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.live_wait);
        v.setViewVisibility(R.id.mascot, big ? View.VISIBLE : View.GONE);
        text(v, R.id.message, message);
        v.setViewVisibility(R.id.time_row, big || message == null ? View.VISIBLE : View.GONE);

        long arrive = top.getLong("arriveAt");
        v.setTextViewText(R.id.time, LiveState.hhmm(arrive) + " 도착");
        // The device counts down itself, so a late update never leaves a frozen "4분 뒤" (spec 2).
        v.setChronometer(R.id.countdown, SystemClock.elapsedRealtime() + (arrive - now), "(%s 뒤)", arrive > now);
        v.setChronometerCountDown(R.id.countdown, true);
        v.setViewVisibility(R.id.countdown, arrive > now ? View.VISIBLE : View.GONE);
        // The reference time sits in the time row's free space: on the position line it cut the stop name (spec 2).
        text(v, R.id.more, (items.length() > 1 ? "외 " + (items.length() - 1) + "대 · " : "") + LiveState.asOf(at));
        text(v, R.id.leave, big && !top.isNull("leaveAt") ? LiveState.hhmm(top.getLong("leaveAt")) + "에 나가세요" : null);

        boolean known = !top.isNull("stopsAway"); // isNull is also true for a missing key
        v.setImageViewResource(R.id.mascot, subway ? R.drawable.mascot_train : R.drawable.mascot_wait);
        v.setTextViewText(R.id.pos, known ? WidgetRender.position(top, subway) : "위치 정보 없음");
        WidgetRender.track(c, v, new JSONArray(known ? LiveState.trackCells(top.getInt("stopsAway")) : Arrays.asList(WidgetRender.UNKNOWN_TRACK)), subway, !known);
        WidgetRender.color(c, v, R.id.pos, known ? R.color.widget_text : R.color.widget_faded);

        StringBuilder others = new StringBuilder();
        for (int i = 1; big && i < items.length(); i++) {
            JSONObject it = items.getJSONObject(i);
            boolean sub = "subway".equals(it.optString("mode"));
            if (others.length() > 0) others.append('\n');
            others.append(it.optString("label")).append(" · ").append(it.optString("place")).append("  ")
                .append(LiveState.hhmm(it.getLong("arriveAt"))).append(" 도착 · ")
                .append(it.isNull("stopsAway") ? "위치 정보 없음" : WidgetRender.position(it, sub));
        }
        text(v, R.id.others, others.length() > 0 ? others.toString() : null);
        return v;
    }

    private static Notification ride(Context c, JSONObject p, long at) throws Exception {
        boolean subway = "subway".equals(p.optString("mode"));
        String message = message(p), dest = p.optString("dest");
        RemoteViews small = rideView(c, p, at, message, false), big = rideView(c, p, at, message, true);
        return base(c, p, LiveState.page(p.optString("url", null), subway))
            .setSubText("탑승 중 · " + p.optString("label"))
            .setContentTitle(dest + "까지")
            .setContentText(message != null ? message : p.isNull("stopsAway") ? dest + "에서 내려요" : p.getInt("stopsAway") + "정거장")
            .setCustomContentView(small).setCustomBigContentView(big)
            .addAction(0, "■ 그만 알리기", call(c, 4, "DELETE", subway ? "/api/subway/rides" : "/api/bus/rides", null, true, null, path(subway)))
            .build();
    }

    private static RemoteViews rideView(Context c, JSONObject p, long at, String message, boolean big) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.live_ride);
        v.setViewVisibility(R.id.mascot, big ? View.VISIBLE : View.GONE);
        v.setImageViewResource(R.id.mascot, "subway".equals(p.optString("mode")) ? R.drawable.mascot_train : R.drawable.mascot_wait);
        text(v, R.id.message, message);
        String dest = p.optString("dest");
        boolean known = !p.isNull("stopsAway");
        // Position unknown from the start: words only (spec 2).
        v.setTextViewText(R.id.dest, (known ? dest + "까지" : dest + "에서 내려요") + " · " + LiveState.asOf(at));
        text(v, R.id.stops, known ? p.optInt("stopsAway") + "정거장" : null);
        v.setViewVisibility(R.id.track, known ? View.VISIBLE : View.GONE);
        if (known) WidgetRender.track(c, v, new JSONArray(LiveState.trackCells(p.optInt("stopsAway"))), "subway".equals(p.optString("mode")), false);
        return v;
    }

    /** What every live notification shares: lock-screen public, gone 6 minutes after it arrives, and a ring sounds once on tayou_alert. */
    private static NotificationCompat.Builder base(Context c, JSONObject p, String page) {
        boolean ring = p.optJSONObject("ring") != null;
        return new NotificationCompat.Builder(c, ring ? ALERT_CHANNEL : LIVE_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_tayou)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(ring ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT)
            .setOnlyAlertOnce(!ring)
            .setShowWhen(false)
            // shortcut: Android 7 (API 24-25) ignores the timeout, so a stale notification stays there until the next push; fine while few users run 7.
            .setTimeoutAfter(LiveState.STALE_MS)
            .setContentIntent(open(c, 0, page));
    }

    private static String message(JSONObject p) {
        JSONObject ring = p.optJSONObject("ring");
        return ring == null ? null : ring.optString("message", null);
    }

    /** The ring fallback when drawing failed: plain text on the sounding channel, same tag and id. */
    private static void basic(Context c, String message) {
        try {
            NotificationManager nm = c.getSystemService(NotificationManager.class);
            channels(c, nm);
            nm.notify(TAG, ID, new NotificationCompat.Builder(c, ALERT_CHANNEL).setSmallIcon(R.drawable.ic_stat_tayou)
                .setContentTitle(c.getString(R.string.app_name)).setContentText(message)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setPriority(NotificationCompat.PRIORITY_HIGH)
                .setTimeoutAfter(LiveState.STALE_MS).setAutoCancel(true).setContentIntent(open(c, 0, "/")).build());
        } catch (Exception ignored) {
            // nothing more we can do without a notification manager
        }
    }

    /** A short note after a button (Android 12+ won't let a button's receiver open the app itself): tap opens path. */
    static void note(Context c, String text, String path) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        channels(c, nm);
        nm.notify(NOTE_TAG, ID, new NotificationCompat.Builder(c, LIVE_CHANNEL).setSmallIcon(R.drawable.ic_stat_tayou)
            .setContentTitle(c.getString(R.string.app_name)).setContentText(text)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setTimeoutAfter(60_000).setAutoCancel(true)
            .setContentIntent(open(c, 5, path)).build());
    }

    static void cancel(Context c) {
        c.getSystemService(NotificationManager.class).cancel(TAG, ID);
    }

    /** tayou_live (shown on the lock screen, silent), and tayou_alert as lib/native-push.ts makes it, in case the app hasn't been opened since install. */
    private static void channels(Context c, NotificationManager nm) {
        if (Build.VERSION.SDK_INT < 26) return;
        if (nm.getNotificationChannel(LIVE_CHANNEL) == null) {
            NotificationChannel live = new NotificationChannel(LIVE_CHANNEL, "실시간 도착", NotificationManager.IMPORTANCE_DEFAULT);
            live.setDescription("기다리거나 타고 있는 동안 잠금화면에 보이는 도착 정보");
            live.setSound(null, null);
            live.enableVibration(false);
            live.setShowBadge(false);
            live.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(live);
        }
        if (nm.getNotificationChannel(ALERT_CHANNEL) == null) {
            // Same values as lib/native-push.ts CHANNEL: a channel's sound can never change once created.
            NotificationChannel alert = new NotificationChannel(ALERT_CHANNEL, "버스·지하철 알림", NotificationManager.IMPORTANCE_HIGH);
            alert.setSound(Uri.parse("android.resource://" + c.getPackageName() + "/raw/tayou_chime"),
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
            alert.enableVibration(true);
            alert.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(alert);
        }
    }

    private static String path(boolean subway) {
        return subway ? "/subway" : "/buses";
    }

    static PendingIntent open(Context c, int code, String path) {
        Intent i = new Intent(c, MainActivity.class).putExtra(MainActivity.EXTRA_PATH, path).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        // negative request codes: the widgets use id * 8 + slot (never negative), so their extras never overwrite these
        return PendingIntent.getActivity(c, -100 - code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** A button that calls the tayou API in LiveActionReceiver (explicit, not exported). */
    private static PendingIntent call(Context c, int code, String method, String apiPath, String body, boolean dismiss, String done, String openPath) {
        Intent i = new Intent(c, LiveActionReceiver.class)
            .putExtra(LiveActionReceiver.METHOD, method).putExtra(LiveActionReceiver.PATH, apiPath).putExtra(LiveActionReceiver.BODY, body)
            .putExtra(LiveActionReceiver.DISMISS, dismiss).putExtra(LiveActionReceiver.DONE, done).putExtra(LiveActionReceiver.OPEN, openPath);
        return PendingIntent.getBroadcast(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void text(RemoteViews v, int id, String s) {
        v.setViewVisibility(id, s == null ? View.GONE : View.VISIBLE);
        if (s != null) v.setTextViewText(id, s);
    }
}
