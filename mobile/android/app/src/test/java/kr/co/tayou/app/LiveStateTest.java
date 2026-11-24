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
    public void expiresSixMinutesAfterLastAt() { // longer than the Worker's 4-5 min reads of far stops
        assertEquals(AT + 360_000, LiveState.expiresAt(AT));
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
