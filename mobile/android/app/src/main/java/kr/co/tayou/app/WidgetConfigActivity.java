package kr.co.tayou.app;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.Intent;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.SparseBooleanArray;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Shown when a widget is placed (and on reconfigure): "자동" or favorites from the stored WidgetSync; the 4×2 takes up to two. */
public class WidgetConfigActivity extends Activity {
    private int id;
    private final List<String> keys = new ArrayList<>();

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)); // back = don't place
        AppWidgetProviderInfo info = id == AppWidgetManager.INVALID_APPWIDGET_ID ? null : AppWidgetManager.getInstance(this).getAppWidgetInfo(id);
        // Exported for the launcher: only an id that is one of our own widgets, so another app can't write configs for made-up ids.
        if (info == null || !getPackageName().equals(info.provider.getPackageName())) {
            finish();
            return;
        }
        boolean large = TayouWidgetLarge.class.getName().equals(info.provider.getClassName());

        List<String> labels = new ArrayList<>();
        keys.add(WidgetPick.AUTO);
        labels.add("자동 · 지금 시간대에 맞는 곳");
        String sync = WidgetStore.sync(this);
        try {
            JSONArray favs = sync == null ? null : new JSONObject(sync).optJSONArray("favorites");
            for (int i = 0; favs != null && i < favs.length(); i++) {
                JSONObject f = favs.getJSONObject(i);
                keys.add(f.getString("key"));
                labels.add((f.has("b") ? "🚌 " : "🚇 ") + f.optString("label"));
            }
        } catch (JSONException ignored) {
            // a broken sync just leaves "자동"
        }

        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(pad, pad, pad, pad);
        TextView head = new TextView(this);
        head.setTextSize(18);
        head.setText(large ? "위젯에 보일 곳 (두 곳까지)" : "위젯에 보일 곳");
        root.addView(head);
        if (keys.size() == 1) {
            TextView hint = new TextView(this);
            hint.setText("타유 앱을 한 번 열면 즐겨찾기를 고를 수 있어요");
            root.addView(hint);
        }
        ListView list = new ListView(this);
        list.setAdapter(new ArrayAdapter<>(this, large ? android.R.layout.simple_list_item_multiple_choice : android.R.layout.simple_list_item_single_choice, labels));
        list.setChoiceMode(large ? ListView.CHOICE_MODE_MULTIPLE : ListView.CHOICE_MODE_SINGLE);
        for (String k : WidgetStore.config(this, id).split("\n")) if (keys.contains(k)) list.setItemChecked(keys.indexOf(k), true);
        root.addView(list, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));

        if (!large) {
            list.setOnItemClickListener((p, view, pos, x) -> save(keys.get(pos)));
        } else {
            // "자동" excludes the favorites, and at most two favorites.
            list.setOnItemClickListener((p, view, pos, x) -> {
                if (!list.isItemChecked(pos)) return;
                if (pos == 0) list.clearChoices();
                list.setItemChecked(0, pos == 0);
                list.setItemChecked(pos, pos == 0 || list.getCheckedItemCount() <= 2);
            });
            Button done = new Button(this);
            done.setText("완료");
            done.setOnClickListener(x -> {
                List<String> picked = new ArrayList<>();
                SparseBooleanArray on = list.getCheckedItemPositions();
                for (int i = 1; i < keys.size(); i++) if (on.get(i)) picked.add(keys.get(i));
                save(picked.isEmpty() ? WidgetPick.AUTO : TextUtils.join("\n", picked));
            });
            root.addView(done);
        }
        setContentView(root);
    }

    private void save(String key) {
        WidgetStore.setConfig(this, id, key);
        WidgetUpdater.renderAll(this);
        WidgetUpdater.refreshAll(this);
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        finish();
    }
}
