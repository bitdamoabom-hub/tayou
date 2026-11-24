package kr.co.tayou.app;

import java.net.URLEncoder;
import java.io.UnsupportedEncodingException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Pure: which places a widget shows now, read from the WidgetSync JSON the web app wrote (lib/widget-slots.ts). */
public final class WidgetPick {
    public static final String AUTO = "auto";
    public static final ZoneId KST = ZoneId.of("Asia/Seoul");
    private static final int MAX = 2; // /api/widget takes 2 places in all

    private WidgetPick() {}

    /**
     * The /api/widget query parts ("b=…" / "s=…", values passed through unchanged, only URL-encoded) for this widget at KST time now.
     * configKey: AUTO, or picked place keys joined by "\n". A picked favorite that no longer exists falls back to auto.
     */
    public static List<String> places(String syncJson, String configKey, LocalTime now) {
        try {
            JSONObject sync = new JSONObject(syncJson == null ? "" : syncJson);
            List<String> out = new ArrayList<>();
            if (configKey != null && !AUTO.equals(configKey)) {
                JSONArray favs = sync.optJSONArray("favorites");
                for (String key : configKey.split("\n")) {
                    JSONObject f = find(favs, key);
                    if (f != null) add(out, f);
                }
                if (!out.isEmpty()) return out;
            }
            String t = String.format(Locale.ROOT, "%02d:%02d", now.getHour(), now.getMinute());
            JSONArray slots = sync.optJSONArray("slots");
            for (int i = 0; slots != null && i < slots.length(); i++) {
                JSONObject s = slots.getJSONObject(i);
                if (t.compareTo(s.getString("from")) >= 0 && t.compareTo(s.getString("to")) < 0) return addAll(out, s.optJSONArray("places"));
            }
            return addAll(out, sync.optJSONArray("fallback"));
        } catch (JSONException e) {
            return Collections.emptyList();
        }
    }

    /** True when the card's reference time "HH:MM" is more than 2 minutes behind now (then times and position are dimmed). */
    public static boolean isStale(String at, LocalTime now) {
        if (at == null) return true;
        try {
            int d = now.toSecondOfDay() - LocalTime.parse(at).toSecondOfDay();
            if (d < -43200) d += 86400; // across midnight
            return d > 120;
        } catch (RuntimeException e) {
            return true;
        }
    }

    /** The sync with its slots emptied when they were computed on another KST day (slots are "today's remaining windows"). */
    public static String todaysSync(String syncJson, LocalDate today) {
        try {
            JSONObject sync = new JSONObject(syncJson);
            LocalDate saved = Instant.parse(sync.optString("savedAt")).atZone(KST).toLocalDate();
            if (!saved.equals(today)) sync.put("slots", new JSONArray());
            return sync.toString();
        } catch (JSONException | RuntimeException e) {
            return syncJson;
        }
    }

    private static JSONObject find(JSONArray arr, String key) throws JSONException {
        for (int i = 0; arr != null && i < arr.length(); i++) if (key.equals(arr.getJSONObject(i).optString("key"))) return arr.getJSONObject(i);
        return null;
    }

    private static List<String> addAll(List<String> out, JSONArray arr) throws JSONException {
        for (int i = 0; arr != null && i < arr.length(); i++) add(out, arr.getJSONObject(i));
        return out;
    }

    private static void add(List<String> out, JSONObject place) {
        if (out.size() >= MAX) return;
        String b = place.optString("b", ""), s = place.optString("s", "");
        if (!b.isEmpty()) out.add("b=" + enc(b));
        else if (!s.isEmpty()) out.add("s=" + enc(s));
    }

    private static String enc(String v) {
        try {
            return URLEncoder.encode(v, "UTF-8"); // the Charset overload is API 33
        } catch (UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }
}
