package kr.co.tayou.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;
import org.json.JSONObject;

/** TayouWidget.save({ json }) from lib/native-widget.ts: stores the WidgetSync and redraws the widgets with it. */
@CapacitorPlugin(name = "TayouWidget")
public class WidgetPlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String json = call.getString("json");
        try {
            if (json == null || json.length() > 200_000) throw new JSONException("size");
            new JSONObject(json);
        } catch (JSONException e) {
            call.reject("bad json");
            return;
        }
        WidgetStore.saveSync(getContext(), json);
        WidgetUpdater.refreshAll(getContext());
        call.resolve();
    }
}
