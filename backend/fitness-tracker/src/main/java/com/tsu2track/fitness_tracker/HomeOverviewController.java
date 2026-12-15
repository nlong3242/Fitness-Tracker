package com.tsu2track.fitness_tracker;

import java.time.LocalDate;
import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.tsu2track.fitness_tracker.service.ExerciseHistoryService;
import com.tsu2track.fitness_tracker.service.HomeOverviewService;
import com.tsu2track.fitness_tracker.validation.DateWindow;

// Home's numbers and its week strip (under /sessions, where the app asks).
@RestController
public class HomeOverviewController {
    private final HomeOverviewService homeOverviewService;
    private final ExerciseHistoryService exerciseHistoryService;
    private final DateWindow dateWindow;

    public HomeOverviewController(HomeOverviewService homeOverviewService,
                                  ExerciseHistoryService exerciseHistoryService, DateWindow dateWindow) {
        this.homeOverviewService = homeOverviewService;
        this.exerciseHistoryService = exerciseHistoryService;
        this.dateWindow = dateWindow;
    }

    /* Home page stats. lastSession / nextPlanned are null when there's none;
       plannedThatDay counts nextPlanned's day's plans still to do, itself
       included (0 with no nextPlanned). weekDays: the week strip, Monday
       (weekStart) to Sunday. lastSessionSets: sets logged in lastSession (0
       with none); its length is lastSession.durationSeconds. nextLastDone:
       when nextPlanned's workout was last finished (null if never, or no
       nextPlanned). latestPr: the newest ★ (ExerciseHistoryService.latestPr),
       null with none. */
    public record HomeOverview(long sessionsThisWeek, Session lastSession,
                               int weekStreak, ScheduledWorkout nextPlanned,
                               long plannedThatDay, List<HomeOverviewService.WeekDay> weekDays,
                               long lastSessionSets, LocalDate nextLastDone,
                               ExerciseHistoryService.LatestPr latestPr) {}

    // The dates Home sends (weekStart, today) must fall in DateWindow (1900
    // to ten years ahead); others are 400 rather than a search of
    // centuries. Home's own wording, which installed apps may show.
    static final String DATE_MESSAGE =
        "must be from " + DateWindow.EARLIEST + " to " + DateWindow.YEARS_AHEAD + " years from today";

    private void checkDate(String field, LocalDate date) {
        dateWindow.check(field, date, DATE_MESSAGE);
    }

    // today defaults to the server's date for pages cached before it was sent.
    @GetMapping("/sessions/overview")
    public HomeOverview getOverview(@RequestParam LocalDate weekStart,
                                    @RequestParam(required = false) LocalDate today) {
        checkDate("weekStart", weekStart);
        checkDate("today", today);
        ScheduledWorkout next = homeOverviewService.findNextPlanned(today != null ? today : dateWindow.today()).orElse(null);
        Session last = homeOverviewService.findLastFinishedSession().orElse(null);
        return new HomeOverview(
            homeOverviewService.countFinishedInWeek(weekStart),
            last,
            homeOverviewService.countWeekStreak(weekStart),
            next,
            next != null ? homeOverviewService.countPlannedOn(next.getDate()) : 0,
            homeOverviewService.weekDays(weekStart),
            last != null ? homeOverviewService.countSets(last) : 0,
            next != null ? homeOverviewService.lastDone(next.getWorkoutId()).orElse(null) : null,
            exerciseHistoryService.latestPr());
    }

    // One week's days for Home's week strip, Monday (weekStart) to Sunday,
    // when stepping to another week (the overview has this week's).
    @GetMapping("/sessions/week")
    public List<HomeOverviewService.WeekDay> getWeek(@RequestParam LocalDate weekStart) {
        checkDate("weekStart", weekStart);
        return homeOverviewService.weekDays(weekStart);
    }
}
