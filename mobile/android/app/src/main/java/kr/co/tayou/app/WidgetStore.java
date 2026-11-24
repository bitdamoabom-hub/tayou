package kr.co.tayou.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.time.LocalDate;
import org.json.JSONException;
import org.json.JSONObject;

/** Device storage for the widgets: the WidgetSync JSON the web app wrote, each widget's pick and its last /api/widget card. No login data. */
final class WidgetStore {
    static final String FETCHED_AT = "fetchedAt";

    private WidgetStore() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("tayou_widget", Context.MODE_PRIVATE);
    }

    static void saveSync(Context c, String json) {
        prefs(c).edit().putString("sync", json).apply();
    }

    /** The sync for today (yesterday's time slots dropped), or null before the app has written one. */
    static String sync(Context c) {
        String s = prefs(c).getString("sync", null);
        return s == null ? null : WidgetPick.todaysSync(s, LocalDate.now(WidgetPick.KST));
    }

    static void setConfig(Context c, int id, String key) {
        prefs(c).edit().putString("cfg_" + id, key).apply();
    }

    static String config(Context c, int id) {
        return prefs(c).getString("cfg_" + id, WidgetPick.AUTO);
    }

    /** Stamped with fetchedAt (epoch ms) so WidgetPick.isStale judges its real age. */
    static void saveCard(Context c, int id, String json) {
        String card;
        try {
            card = new JSONObject(json).put(FETCHED_AT, System.currentTimeMillis()).toString();
        } catch (JSONException e) {
            card = json; // drawn as no card anyway
        }
        prefs(c).edit().putString("card_" + id, card).apply();
    }

    static String card(Context c, int id) {
        return prefs(c).getString("card_" + id, null);
    }

    static void forget(Context c, int[] ids) {
        SharedPreferences.Editor e = prefs(c).edit();
        for (int id : ids) e.remove("cfg_" + id).remove("card_" + id);
        e.apply();
    }
}
