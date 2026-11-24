package kr.co.tayou.app;

import static org.junit.Assert.*;

import java.util.Arrays;
import org.junit.Test;

public class LiveStateTest {
    static final long AT = 1_795_000_000_000L; // any epoch ms

    @Test
    public void olderAtIsDropped() {
        assertFalse(LiveState.accept(AT, AT - 30_000));
    }

    @Test
    public void sameAtIsIgnored() {
        assertFalse(LiveState.accept(AT, AT));
    }

    @Test
    public void newerAtIsTaken() {
        assertTrue(LiveState.accept(AT, AT + 1));
        assertTrue(LiveState.accept(0, AT)); // nothing shown yet
    }

    @Test
    public void waitAfterEndSameDayIsTaken() {
        // end at AT, then a new window opens later the same day: its wait is newer, so it shows again
        assertTrue(LiveState.accept(AT, AT + 3 * 3600_000L));
    }

    @Test
    public void staysSixMinutes() { // longer than the Worker's 4-5 min reads of far stops
        assertEquals(360_000, LiveState.STALE_MS);
    }

    @Test
    public void ringStillPostsWhenThePhoneClockIsAhead() { // phone 7 min fast: the alert must still sound, as the full card
        assertEquals(LiveState.Action.SHOW, LiveState.action(0, AT, AT + 7 * 60_000, true, false));
        assertEquals(LiveState.Action.SHOW, LiveState.action(AT - 60_000, AT, AT + 60 * 60_000, true, false));
    }

    @Test
    public void olderRingStillSounds() { // out of order: a newer quiet update came first; the ring rings as plain text
        assertEquals(LiveState.Action.BASIC, LiveState.action(AT, AT - 30_000, AT, true, false));
    }

    @Test
    public void sameRingDeliveredTwiceSoundsOnce() { // every ring gets its own `at` (Worker ringAt), so an equal one is FCM redelivering it
        assertEquals(LiveState.Action.DROP, LiveState.action(AT, AT, AT, true, false));
    }

    @Test
    public void staleOrOlderQuietUpdateIsDropped() {
        assertEquals(LiveState.Action.DROP, LiveState.action(0, AT, AT + 7 * 60_000, false, false));
        assertEquals(LiveState.Action.DROP, LiveState.action(AT, AT - 30_000, AT, false, false));
        assertEquals(LiveState.Action.SHOW, LiveState.action(AT - 60_000, AT, AT + 5_000, false, false));
    }

    @Test
    public void newerEndCancelsOlderEndIsDropped() {
        assertEquals(LiveState.Action.CANCEL, LiveState.action(AT - 60_000, AT, AT + 7 * 60_000, false, true));
        assertEquals(LiveState.Action.DROP, LiveState.action(AT, AT - 60_000, AT, false, true));
    }

    @Test
    public void tapOpensTheLinesOwnPage() { // the page the alert push opened: that bus with its plate, 탔어요 one tap away
        assertEquals("/bus?route=1&p=P1&ride=1", LiveState.page("/bus?route=1&p=P1&ride=1", false));
        assertEquals("/subway?station=a&ride=1234", LiveState.page("/subway?station=a&ride=1234", true));
    }

    @Test
    public void anythingButASameSitePageOpensTheList() {
        for (String bad : new String[] {null, "", "null", "//evil.example/x", "https://evil.example/", "/api/alerts/1", "bus"}) {
            assertEquals("/buses", LiveState.page(bad, false));
            assertEquals("/subway", LiveState.page(bad, true));
        }
    }

    @Test
    public void asOfIsKstHhmm() {
        assertEquals("08:08 기준", LiveState.asOf(java.time.Instant.parse("2026-11-23T23:08:59Z").toEpochMilli()));
    }

    @Test
    public void hhmmIsKst() {
        assertEquals("08:12", LiveState.hhmm(java.time.Instant.parse("2026-11-23T23:12:30Z").toEpochMilli()));
    }

    @Test
    public void trackCellsMatchTheServer() { // lib/widget-card.ts trackCells
        assertEquals(Arrays.asList("bus"), LiveState.trackCells(0));
        assertEquals(Arrays.asList("bus", "mine"), LiveState.trackCells(1));
        assertEquals(Arrays.asList("bus", "stop", "stop", "stop", "mine"), LiveState.trackCells(4));
        assertEquals(Arrays.asList("bus", "gap", "stop", "stop", "mine"), LiveState.trackCells(9));
    }
}
