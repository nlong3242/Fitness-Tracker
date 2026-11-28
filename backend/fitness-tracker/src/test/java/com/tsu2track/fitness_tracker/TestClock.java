package com.tsu2track.fitness_tracker;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

/* The server's clock for tests that act on a given day the way the app
   would on that day: the server keeps the app's "today" and "weekStart"
   within a day of its own date (DateWindow), so the test moves the server
   there first. Real time until set. Use it as the Clock bean:
     @TestBean Clock clock;  static Clock clock() { return new TestClock(); }
   and move it with TestClock.on(clock, day). */
public class TestClock extends Clock {
    private final ZoneId zone = ZoneId.systemDefault();
    private Instant fixed;

    // Midday on `day`, so a day either side stays that day.
    public void set(LocalDate day) {
        fixed = day.atTime(12, 0).atZone(zone).toInstant();
    }

    public static void on(Clock clock, LocalDate day) {
        ((TestClock) clock).set(day);
    }

    // Back to real time.
    public static void real(Clock clock) {
        ((TestClock) clock).fixed = null;
    }

    @Override public ZoneId getZone() { return zone; }
    @Override public Clock withZone(ZoneId zone) { return this; }
    @Override public Instant instant() { return fixed != null ? fixed : Instant.now(); }
}
