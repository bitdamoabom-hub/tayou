package kr.co.tayou.app;

import android.content.Context;
import android.text.TextUtils;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.time.LocalTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/** Every 15 minutes (and on ↻ / app sync): one /api/widget call per distinct place set, cards stored, widgets redrawn. */
public class WidgetRefreshWorker extends Worker {
    public WidgetRefreshWorker(@NonNull Context c, @NonNull WorkerParameters p) {
        super(c, p);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        String sync = WidgetStore.sync(c);
        int[] all = WidgetUpdater.ids(c), small = WidgetUpdater.smallIds(c);
        LocalTime now = LocalTime.now(WidgetPick.KST);
        Map<String, String> got = new HashMap<>(); // widgets showing the same places share one call
        for (int id : all) {
            if (sync == null || WidgetUpdater.locked(sync, all, id)) continue;
            List<String> q = WidgetPick.places(sync, WidgetStore.config(c, id), now);
            if (WidgetUpdater.isSmall(small, id) && q.size() > 1) q = q.subList(0, 1); // 2×1 shows one place
            if (q.isEmpty()) {
                WidgetStore.saveCard(c, id, "{\"rows\":[]}"); // nothing to show: no favorites yet
                continue;
            }
            String query = TextUtils.join("&", q);
            if (!got.containsKey(query)) got.put(query, fetch(query));
            String card = got.get(query);
            if (card != null) WidgetStore.saveCard(c, id, card); // on failure the old card stays and dims as it ages
        }
        WidgetUpdater.renderAll(c);
        WidgetUpdater.scheduleDim(c);
        return Result.success();
    }

    /** The WidgetCard JSON, or null on any failure. */
    private static String fetch(String query) {
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(BuildConfig.API_BASE + "/api/widget?" + query).openConnection();
            h.setConnectTimeout(10_000);
            h.setReadTimeout(10_000);
            if (h.getResponseCode() != 200) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            try (InputStream in = h.getInputStream()) {
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            }
            String body = out.toString("UTF-8");
            new JSONObject(body); // only keep what parses
            return body;
        } catch (IOException | JSONException e) {
            return null;
        } finally {
            if (h != null) h.disconnect();
        }
    }
}
