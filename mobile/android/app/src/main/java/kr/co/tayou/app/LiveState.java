package kr.co.tayou.app;

import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** The lock-screen live notification's pure rules: which push to take, when it goes stale, and what it draws. */
final class LiveState {
    static final long STALE_MS = 3 * 60_000;
    private static final int FULL_TRACK = 4; // the track is at most 5 cells, like the widget
    private static final DateTimeFormatter HHMM = DateTimeFormatter.ofPattern("HH:mm");

    private LiveState() {}

    /** Only a push newer than the last one taken (FCM can deliver out of order). `end` is just another push, so a later `wait` opens a new window. */
    static boolean accept(long lastAt, long at) {
        return at > lastAt;
    }

    /** No newer push for 3 minutes after the last `at`: the notification goes rather than show an old countdown. */
    static long expiresAt(long at) {
        return at + STALE_MS;
    }

    static String hhmm(long ms) {
        return Instant.ofEpochMilli(ms).atZone(WidgetPick.KST).format(HHMM);
    }

    /** Bus → my stop as track cells; the same rule as lib/widget-card.ts trackCells. */
    static List<String> trackCells(int stopsAway) {
        if (stopsAway > FULL_TRACK) return Arrays.asList("bus", "gap", "stop", "stop", "mine");
        List<String> out = new ArrayList<>();
        out.add("bus");
        if (stopsAway == 0) return out;
        for (int i = 1; i < stopsAway; i++) out.add("stop");
        out.add("mine");
        return out;
    }
}
