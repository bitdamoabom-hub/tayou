package kr.co.tayou.app;

import static org.junit.Assert.assertEquals;

import org.json.JSONObject;
import org.junit.Test;

public class WidgetRenderTest {
    private static JSONObject pos(int n, String now) throws Exception {
        return new JSONObject().put("stopsAway", n).put("nowName", now);
    }

    @Test
    public void briefPositionLeavesTheRoomToTheStopName() throws Exception {
        assertEquals("🚌 3정거장 전 · 이수 지나는 중", WidgetRender.position(pos(3, "이수"), false));
        assertEquals("3정거장 전 · 이수", WidgetRender.position(pos(3, "이수"), false, true));
        assertEquals("곧 도착 · 교대", WidgetRender.position(pos(0, "교대"), true, true));
    }
}
