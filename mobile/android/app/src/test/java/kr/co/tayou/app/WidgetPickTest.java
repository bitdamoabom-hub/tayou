package kr.co.tayou.app;

import static org.junit.Assert.*;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Arrays;
import java.util.Collections;
import org.json.JSONObject;
import org.junit.Test;

public class WidgetPickTest {
    static long kst(String t) {
        return java.time.LocalDateTime.parse(t).atZone(WidgetPick.KST).toInstant().toEpochMilli();
    }

    // Same shape lib/widget-slots.ts writes: a 5-part b (pinned route) and an s with an empty walk.
    static final String SYNC = "{"
        + "\"favorites\":[{\"key\":\"b:gg:206000001::3:200000012\",\"b\":\"gg:206000001::3:200000012\",\"label\":\"찬우물\"},"
        + "{\"key\":\"s:사당:1004:상행:\",\"s\":\"사당:1004:상행:\",\"label\":\"사당\"}],"
        + "\"slots\":[{\"from\":\"07:50\",\"to\":\"08:20\",\"places\":[{\"key\":\"b:gg:206000001:200000012:3\",\"b\":\"gg:206000001:200000012:3\",\"label\":\"찬우물\"},"
        + "{\"key\":\"s:사당:1004:상행:7\",\"s\":\"사당:1004:상행:7\",\"label\":\"사당\"}]}],"
        + "\"fallback\":[{\"key\":\"s:강남:1002::\",\"s\":\"강남:1002::\",\"label\":\"강남\"}],"
        + "\"plan\":\"free\",\"plansOn\":false,\"savedAt\":\"2026-11-23T22:30:00.000Z\"}";

    @Test
    public void autoInsideSlotGivesTheSlotPlaces() {
        assertEquals(Arrays.asList("b=gg%3A206000001%3A200000012%3A3", "s=%EC%82%AC%EB%8B%B9%3A1004%3A%EC%83%81%ED%96%89%3A7"),
            WidgetPick.places(SYNC, WidgetPick.AUTO, LocalTime.of(7, 55)));
    }

    @Test
    public void autoOutsideSlotsGivesFallback() {
        assertEquals(Collections.singletonList("s=%EA%B0%95%EB%82%A8%3A1002%3A%3A"), WidgetPick.places(SYNC, WidgetPick.AUTO, LocalTime.of(8, 20)));
        assertEquals(Collections.singletonList("s=%EA%B0%95%EB%82%A8%3A1002%3A%3A"), WidgetPick.places(SYNC, WidgetPick.AUTO, LocalTime.of(7, 49, 59)));
    }

    @Test
    public void pickedKeysWinAndPassBUnchanged() {
        assertEquals(Collections.singletonList("b=gg%3A206000001%3A%3A3%3A200000012"),
            WidgetPick.places(SYNC, "b:gg:206000001::3:200000012", LocalTime.of(7, 55)));
        assertEquals(Arrays.asList("s=%EC%82%AC%EB%8B%B9%3A1004%3A%EC%83%81%ED%96%89%3A", "b=gg%3A206000001%3A%3A3%3A200000012"),
            WidgetPick.places(SYNC, "s:사당:1004:상행:\nb:gg:206000001::3:200000012", LocalTime.of(7, 55)));
    }

    @Test
    public void deletedFavoriteFallsBackToAuto() {
        assertEquals(2, WidgetPick.places(SYNC, "b:gone:1::", LocalTime.of(7, 55)).size());
    }

    @Test
    public void nothingSyncedGivesNothing() {
        assertEquals(Collections.emptyList(), WidgetPick.places(null, WidgetPick.AUTO, LocalTime.of(7, 55)));
        assertEquals(Collections.emptyList(), WidgetPick.places("not json", WidgetPick.AUTO, LocalTime.of(7, 55)));
    }

    @Test
    public void staleAfterTwoMinutes() {
        long t = kst("2026-11-24T08:05:00");
        assertTrue(WidgetPick.isStale(t, t + 150_000));
        assertFalse(WidgetPick.isStale(t, t + 119_000));
        assertFalse(WidgetPick.isStale(t, t - 20_000)); // NTP nudged the clock back a little
        assertTrue(WidgetPick.isStale(kst("2026-11-24T23:59:00"), kst("2026-11-25T00:02:00"))); // across midnight
        assertTrue(WidgetPick.isStale(0, t)); // saved before fetchedAt existed
    }

    @Test
    public void cardFromLastNightIsStale() { // 18:00 card redrawn at 08:00 next morning (reboot, offline): 14 h old, not fresh
        assertTrue(WidgetPick.isStale(kst("2026-11-23T18:00:00"), kst("2026-11-24T08:00:00")));
    }

    @Test
    public void yesterdaysSlotsAreDropped() throws Exception {
        // savedAt 22:30Z = 07:30 KST on 11-24
        assertEquals(1, new JSONObject(WidgetPick.todaysSync(SYNC, LocalDate.of(2026, 11, 24))).getJSONArray("slots").length());
        assertEquals(0, new JSONObject(WidgetPick.todaysSync(SYNC, LocalDate.of(2026, 11, 25))).getJSONArray("slots").length());
    }
}
