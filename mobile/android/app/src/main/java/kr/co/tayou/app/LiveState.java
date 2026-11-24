package kr.co.tayou.app;

import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** The lock-screen live notification's pure rules: which push to take, when it goes stale, and what it draws. */
final class LiveState {
    // Far stops are read every 4-5 min (lib/alert-logic.ts nextIntervalMin): a shorter timeout blinked the notification off between reads.
    // Counted from when the phone gets the push, not from `at`: a phone clock running ahead would shorten it or cancel on arrival.
    static final long STALE_MS = 6 * 60_000;
    private static final int FULL_TRACK = 4; // the track is at most 5 cells, like the widget
    private static final DateTimeFormatter HHMM = DateTimeFormatter.ofPattern("HH:mm");

    private LiveState() {}

    /** Only a push newer than the last one taken (FCM can deliver out of order). `end` is just another push, so a later `wait` opens a new window. */
    static boolean accept(long lastAt, long at) {
        return at > lastAt;
    }

    enum Action { SHOW, BASIC, CANCEL, DROP }

    /** What handle() does with a push: draw it, ring with plain text, take the notification down, or ignore it.
     *  A ring is the alert itself (it replaced the alert push), so it always sounds: whatever the phone clock says, and as plain
     *  text when a newer push is already up. `now - at` mixes the server's and the phone's clocks, so it only drops quiet updates. */
    static Action action(long lastAt, long at, long now, boolean ring, boolean end) {
        if (ring) return at == lastAt ? Action.DROP : accept(lastAt, at) ? Action.SHOW : Action.BASIC; // equal `at` = FCM redelivered this ring
        if (!accept(lastAt, at)) return Action.DROP;
        if (end) return Action.CANCEL;
        return now - at >= STALE_MS ? Action.DROP : Action.SHOW; // already old: the one on screen times out by itself
    }

    /** Where a tap goes: the line's own page (LiveWait.url, the alert push's page) when it is a same-site page, else the mode's list.
     *  Not "//" (another host) and not "/api" (not a page). */
    static String page(String url, boolean subway) {
        return isPage(url) ? url : subway ? "/subway" : "/buses";
    }

    /** A page on the app's own site: starts with "/", not "//" (another host) and not "/api" (not a page). MainActivity uses it too. */
    static boolean isPage(String path) {
        return path != null && path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/api");
    }

    static String hhmm(long ms) {
        return Instant.ofEpochMilli(ms).atZone(WidgetPick.KST).format(HHMM);
    }

    /** "08:08 기준": when the position was read, so an older one reads as such (spec 2 "08:12 도착 (08:08 기준)"). */
    static String asOf(long at) {
        return hhmm(at) + " 기준";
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
