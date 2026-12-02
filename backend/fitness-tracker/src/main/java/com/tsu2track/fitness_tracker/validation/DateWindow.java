package com.tsu2track.fitness_tracker.validation;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import com.tsu2track.fitness_tracker.ApiFieldException;

/* The dates the app accepts from a user (3-06, M13), in one place:
   - any date sent: 1900-01-01 to 10 years from the server's today, else
     400 (check, or @InDateWindow on a request body field). Outside it,
     H2 stores some dates wrongly and calendar look-aheads get long;
   - the app's own "today" (and the Monday of its week): the phone's date,
     so it may differ from the server's, but only by a time zone. Kept to
     the server's date ± 1 day (clientToday / clientWeekStart), so it
     can't backdate a repeat rule or a weekly goal change (3-08).
   The server's date comes from the Clock bean (Pacific/Auckland in
   production; TZ is set on the host). */
@Component
public class DateWindow {
    public static final LocalDate EARLIEST = LocalDate.of(1900, 1, 1);
    public static final int YEARS_AHEAD = 10;
    public static final String MESSAGE = "Dates must be between 1900-01-01 and 10 years from today.";

    private final Clock clock;

    public DateWindow(Clock clock) {
        this.clock = clock;
    }

    public LocalDate today() {
        return LocalDate.now(clock);
    }

    public LocalDate latest() {
        return today().plusYears(YEARS_AHEAD);
    }

    public boolean contains(LocalDate date) {
        return !date.isBefore(EARLIEST) && !date.isAfter(latest());
    }

    // The date itself (null passes: required-ness is checked elsewhere), or
    // a 400 for `field` when it's outside the window.
    public LocalDate check(String field, LocalDate date) {
        return check(field, date, MESSAGE);
    }

    // The same with the caller's own message (Home's overview keeps its
    // older wording).
    public LocalDate check(String field, LocalDate date, String message) {
        if (date != null && !contains(date)) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, field, message);
        }
        return date;
    }

    // The app's today, kept within a day of the server's; the server's
    // date when not sent.
    public LocalDate clientToday(LocalDate sent) {
        LocalDate today = today();
        if (sent == null) return today;
        return clamp(sent, today.minusDays(1), today.plusDays(1));
    }

    // The Monday of the app's week, kept within the weeks of the server's
    // date ± 1 day; null stays null (the caller's default).
    public LocalDate clientWeekStart(LocalDate sent) {
        if (sent == null) return null;
        LocalDate today = today();
        return clamp(sent, monday(today.minusDays(1)), monday(today.plusDays(1)));
    }

    private static LocalDate monday(LocalDate day) {
        return day.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
    }

    private static LocalDate clamp(LocalDate date, LocalDate min, LocalDate max) {
        if (date.isBefore(min)) return min;
        if (date.isAfter(max)) return max;
        return date;
    }
}
