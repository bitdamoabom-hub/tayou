package kr.co.tayou.app;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;
import java.util.Arrays;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** A WidgetCard (GET /api/widget) → RemoteViews. Draws only; every number comes from the server. */
final class WidgetRender {
    static final String[] UNKNOWN_TRACK = { "stop", "stop", "stop", "mine" };

    private WidgetRender() {}

    static RemoteViews build(Context c, int id, boolean small, boolean locked, boolean synced, String cardJson, boolean roomy, boolean wide, long now) {
        RemoteViews v = new RemoteViews(c.getPackageName(), small ? R.layout.widget_small : R.layout.widget_large);
        v.setOnClickPendingIntent(R.id.refresh, WidgetUpdater.broadcast(c, WidgetUpdater.ACTION_REFRESH));
        if (locked) return message(c, v, id, "구독하면 위젯을 더 쓸 수 있어요", "/me");
        JSONObject card;
        try {
            card = cardJson == null ? null : new JSONObject(cardJson);
        } catch (JSONException e) {
            card = null;
        }
        if (card == null) return message(c, v, id, synced ? "불러오는 중…" : "타유 앱을 한 번 열면 즐겨찾기가 보여요", "/");
        JSONArray rows = card.optJSONArray("rows");
        if (rows == null || rows.length() == 0) {
            return message(c, v, id, card.has("at") ? "지금 보여 줄 도착 정보가 없어요" : "즐겨찾기를 추가하면 여기에 보여요", "/");
        }

        String at = card.optString("at");
        boolean stale = WidgetPick.isStale(card.optLong(WidgetStore.FETCHED_AT), now);
        v.setViewVisibility(R.id.message, View.GONE);
        v.setViewVisibility(R.id.content, View.VISIBLE);
        // Old card: the reference time and ↻ stand out so the dimmed times read as "tap to refresh".
        v.setInt(R.id.refresh, "setBackgroundResource", stale ? R.drawable.widget_refresh_hot : 0);
        color(c, v, R.id.refresh, stale ? R.color.widget_on_accent : R.color.widget_accent);
        color(c, v, R.id.at, stale ? R.color.widget_accent : R.color.widget_sub);
        if (small) {
            v.setTextViewText(R.id.at, at);
            fill(c, v, rows.optJSONObject(0), stale, true, roomy, wide, id, 0);
        } else {
            v.setTextViewText(R.id.at, at + " 기준");
            v.removeAllViews(R.id.rows); // a same-layout update re-applies onto the old views: clear before adding
            for (int i = 0; i < Math.min(2, rows.length()); i++) {
                RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget_row);
                fill(c, r, rows.optJSONObject(i), stale, false, true, true, id, i);
                r.setViewVisibility(R.id.divider, i == 0 ? View.GONE : View.VISIBLE);
                v.addView(R.id.rows, r);
            }
            v.setViewVisibility(R.id.footer, rows.length() == 1 ? View.VISIBLE : View.GONE); // two places: each row opens its own stop
            JSONObject first = rows.optJSONObject(0);
            v.setOnClickPendingIntent(R.id.footer, open(c, id, 2, first == null ? "/" : first.optString("url", "/")));
        }
        return v;
    }

    /** wide = a 2×1 with room for the "다음 08:27" chip beside the time; a narrower one moves it to the bottom line when tall enough. */
    private static void fill(Context c, RemoteViews v, JSONObject row, boolean stale, boolean small, boolean roomy, boolean wide, int id, int index) {
        if (row == null) row = new JSONObject();
        boolean subway = "subway".equals(row.optString("mode"));
        String place = row.optString("place");
        v.setImageViewResource(R.id.mascot, subway ? R.drawable.mascot_train : R.drawable.mascot_wait);
        v.setTextViewText(R.id.title, row.optString("title") + (place.isEmpty() ? "" : " · " + place + (subway ? " 방면" : "")));

        JSONArray times = row.optJSONArray("times");
        if (times == null) times = new JSONArray();
        String leave = row.isNull("leaveAt") ? null : row.optString("leaveAt", null);
        v.setTextViewText(R.id.time, times.optString(0, "--:--"));
        String next = times.length() > 1 ? "다음 " + times.optString(1) : null, walk = leave != null ? "🚶 " + leave + "에 나가세요" : null;
        if (!small) {
            text(v, R.id.next, next == null ? null : next + (times.length() > 2 ? " · 그다음 " + times.optString(2) : ""));
            text(v, R.id.walk, walk);
        } else if (wide) {
            text(v, R.id.next, !roomy && leave != null ? leave + " 출발" : next);
            text(v, R.id.walk, roomy ? walk : null);
        } else { // a squeezed chip draws as an empty pill
            text(v, R.id.next, null);
            text(v, R.id.walk, roomy ? (walk != null ? walk : next) : null);
        }

        JSONObject pos = row.optJSONObject("position");
        boolean known = pos != null && !pos.isNull("stopsAway");
        v.setTextViewText(R.id.pos, known ? position(pos, subway, small) : "위치 정보 없음");
        JSONArray cells = known ? pos.optJSONArray("track") : null;
        track(c, v, cells != null && cells.length() > 0 ? cells : new JSONArray(Arrays.asList(UNKNOWN_TRACK)), subway, stale || !known);

        // Set both states every time: a same-layout update keeps the previous colours otherwise.
        color(c, v, R.id.time, stale ? R.color.widget_faded : R.color.widget_accent);
        color(c, v, R.id.arrive, stale ? R.color.widget_faded : R.color.widget_accent);
        color(c, v, R.id.next, stale ? R.color.widget_faded : R.color.widget_text);
        color(c, v, R.id.pos, stale || !known ? R.color.widget_faded : R.color.widget_text);
        v.setOnClickPendingIntent(R.id.row, open(c, id, index, row.optString("url", "/")));
    }

    /** "🚌 3정거장 전 · 이수 지나는 중", "🚇 2정거장 전 · 이수", "곧 도착 · 이수" (spec 0). */
    static String position(JSONObject pos, boolean subway) {
        return position(pos, subway, false);
    }

    /** brief (2×1): "3정거장 전 · 이수", no icon (the track shows it) and no "지나는 중", so the stop name gets the room. */
    static String position(JSONObject pos, boolean subway, boolean brief) {
        int n = pos.optInt("stopsAway");
        String now = pos.isNull("nowName") ? "" : pos.optString("nowName");
        String icon = brief ? "" : subway ? "🚇 " : "🚌 ";
        if (n == 0) return icon + "곧 도착" + (now.isEmpty() ? "" : " · " + now);
        return icon + n + "정거장 전" + (now.isEmpty() ? "" : " · " + now + (subway || brief ? "" : " 지나는 중"));
    }

    /** ●──●──🚌──●──📍: a cell per track entry with a line between. */
    static void track(Context c, RemoteViews v, JSONArray cells, boolean subway, boolean faded) {
        v.removeAllViews(R.id.track);
        for (int i = 0; i < cells.length(); i++) {
            if (i > 0) v.addView(R.id.track, cell(c, R.layout.track_link, R.drawable.track_line, faded));
            String k = cells.optString(i);
            int d = "bus".equals(k) ? (subway ? R.drawable.track_train : R.drawable.track_bus)
                : "gap".equals(k) ? R.drawable.track_gap : "mine".equals(k) ? R.drawable.track_mine : R.drawable.track_stop;
            v.addView(R.id.track, cell(c, R.layout.track_cell, d, faded));
        }
    }

    private static RemoteViews cell(Context c, int layout, int drawable, boolean faded) {
        RemoteViews r = new RemoteViews(c.getPackageName(), layout);
        r.setImageViewResource(R.id.cell, drawable);
        r.setInt(R.id.cell, "setImageAlpha", faded ? 80 : 255);
        return r;
    }

    private static RemoteViews message(Context c, RemoteViews v, int id, String text, String path) {
        v.setViewVisibility(R.id.content, View.GONE);
        v.setViewVisibility(R.id.message, View.VISIBLE);
        v.setTextViewText(R.id.message, text);
        v.setTextViewText(R.id.at, "");
        v.setInt(R.id.refresh, "setBackgroundResource", 0);
        v.setOnClickPendingIntent(R.id.message, open(c, id, 3, path));
        return v;
    }

    private static void text(RemoteViews v, int id, String s) {
        v.setViewVisibility(id, s == null ? View.GONE : View.VISIBLE);
        if (s != null) v.setTextViewText(id, s);
    }

    static void color(Context c, RemoteViews v, int id, int res) {
        if (Build.VERSION.SDK_INT >= 31) v.setColor(id, "setTextColor", res); // resolved by the launcher, so it follows dark mode
        else v.setTextColor(id, c.getColor(res));
    }

    /** Opens the app at path (row.url, e.g. "/buses?stop=gg:123"); one request code per widget and slot so extras don't overwrite. */
    private static PendingIntent open(Context c, int id, int slot, String path) {
        Intent i = new Intent(c, MainActivity.class).putExtra(MainActivity.EXTRA_PATH, path).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, id * 8 + slot, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
