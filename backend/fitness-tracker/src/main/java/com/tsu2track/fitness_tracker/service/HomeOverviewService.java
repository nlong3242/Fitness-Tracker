package com.tsu2track.fitness_tracker.service;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;

import org.springframework.stereotype.Service;

import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.ScheduleStatus;
import com.tsu2track.fitness_tracker.ScheduledWorkout;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* Home's numbers: the week strip and the selected day's card, this week's
   count and the streak, the next plan, and the last finished workout.
   weekStart comes from the client so "this week" follows the user's local
   calendar (Monday start, like the calendar view). */
@Service
public class HomeOverviewService {
    private final SessionRepository sessionRepository;
    private final ExerciseSetRepository exerciseSetRepository;
    private final WeeklyGoals weeklyGoals;
    private final CalendarPlans calendarPlans;

    public HomeOverviewService(SessionRepository sessionRepository,
                               ExerciseSetRepository exerciseSetRepository,
                               WeeklyGoals weeklyGoals,
                               CalendarPlans calendarPlans) {
        this.sessionRepository = sessionRepository;
        this.exerciseSetRepository = exerciseSetRepository;
        this.weeklyGoals = weeklyGoals;
        this.calendarPlans = calendarPlans;
    }

    private static final int DAYS_IN_WEEK = 7;

    // The week's Sunday, from its Monday.
    private static LocalDate weekEnd(LocalDate weekStart) {
        return weekStart.plusDays(DAYS_IN_WEEK - 1);
    }

    public long countFinishedInWeek(LocalDate weekStart) {
        return sessionRepository.countByUserIdAndFinishedTrueAndDateBetween(
            CurrentUser.id(), weekStart, weekEnd(weekStart));
    }

    public Optional<Session> findLastFinishedSession() {
        return sessionRepository.findFirstByUserIdAndFinishedTrueOrderByDateDescIdDesc(CurrentUser.id());
    }

    // When a workout was last finished ("last done Mon 10 Nov"); empty if never.
    public Optional<LocalDate> lastDone(Long workoutId) {
        return sessionRepository
            .findFirstByUserIdAndWorkout_IdAndFinishedTrueOrderByDateDescIdDesc(CurrentUser.id(), workoutId)
            .map(Session::getDate);
    }

    // Sets logged in a session, each side of a one-sided exercise counted
    // on its own (the summary's Sets total counts the same way).
    public long countSets(Session session) {
        return exerciseSetRepository.countBySession_Id(session.getId());
    }

    /* Weeks in a row (Monday start) that met that week's goal (finished
       sessions; WeeklyGoals, one with no goal), counting back from
       weekStart. The current week doesn't break the streak before it's met:
       then it starts from last week. */
    public int countWeekStreak(LocalDate weekStart) {
        // Finished sessions per week: [0] this week, [1] last week, ...
        Map<Long, Integer> perWeek = new HashMap<>();
        for (LocalDate date : sessionRepository.findFinishedSessionDatesUpTo(CurrentUser.id(), weekEnd(weekStart))) {
            long weeksBack = Math.floorDiv(ChronoUnit.DAYS.between(date, weekStart) + DAYS_IN_WEEK - 1, DAYS_IN_WEEK);
            perWeek.merge(weeksBack, 1, Integer::sum);
        }
        Function<LocalDate, Integer> goal = weeklyGoals.forWeeks();
        long back = 0;
        if (perWeek.getOrDefault(0L, 0) < goal.apply(weekStart)) back = 1;
        int streak = 0;
        while (perWeek.getOrDefault(back, 0) >= goal.apply(weekStart.minusWeeks(back))) {
            streak++;
            back++;
        }
        return streak;
    }

    /* Home's week strip and selected-day card, one per day Monday to
       Sunday. done: a finished session that day. planned: a plan still to
       do that day (saved or from a repeat rule; done and skipped ones don't
       count). Both can be true; the page shows done first.
       sessions: that day's finished workouts, in the order they were made,
       with their set count (each side on its own, like the summary) and
       length (null without a stopwatch time). plans: that day's plans still
       to do, saved ones first; scheduleId is null for a repeat rule's day.
       skipped: the plans marked skipped that day (like the calendar, the page
       also counts a past day's plans still to do as skipped). */
    public record DaySession(Long sessionId, Long workoutId, String workoutName, long sets, Long durationSeconds) {}
    public record DayPlan(Long scheduleId, Long workoutId, String workoutName) {}
    public record WeekDay(LocalDate date, boolean done, boolean planned,
                          List<DaySession> sessions, List<DayPlan> plans, List<DayPlan> skipped) {}

    public List<WeekDay> weekDays(LocalDate weekStart) {
        LocalDate weekEnd = weekEnd(weekStart);
        Map<LocalDate, List<DaySession>> sessions = new HashMap<>();
        List<Session> finished = sessionRepository
            .findByUserIdAndFinishedTrueAndDateBetweenOrderByDateAscIdAsc(CurrentUser.id(), weekStart, weekEnd);
        // Their set counts in one query, not one each.
        Map<Long, Long> setCounts = new HashMap<>();
        if (!finished.isEmpty()) {
            for (Object[] row : exerciseSetRepository.countBySessionIds(finished.stream().map(Session::getId).toList())) {
                setCounts.put((Long) row[0], ((Number) row[1]).longValue());
            }
        }
        for (Session session : finished) {
            sessions.computeIfAbsent(session.getDate(), d -> new ArrayList<>()).add(new DaySession(
                session.getId(), session.getWorkoutId(), session.getWorkout().getName(),
                setCounts.getOrDefault(session.getId(), 0L), session.getDurationSeconds()));
        }
        Map<LocalDate, List<DayPlan>> plans = new HashMap<>();
        Map<LocalDate, List<DayPlan>> skipped = new HashMap<>();
        for (ScheduledWorkout plan : calendarPlans.between(weekStart, weekEnd)) {
            Map<LocalDate, List<DayPlan>> into = plan.getStatus() == ScheduleStatus.PLANNED ? plans
                : plan.getStatus() == ScheduleStatus.SKIPPED ? skipped : null;
            if (into == null) continue;
            into.computeIfAbsent(plan.getDate(), d -> new ArrayList<>())
                .add(new DayPlan(plan.getId(), plan.getWorkoutId(), plan.getWorkout().getName()));
        }
        List<WeekDay> days = new ArrayList<>();
        for (LocalDate day = weekStart; !day.isAfter(weekEnd); day = day.plusDays(1)) {
            List<DaySession> done = sessions.getOrDefault(day, List.of());
            List<DayPlan> planned = plans.getOrDefault(day, List.of());
            days.add(new WeekDay(day, !done.isEmpty(), !planned.isEmpty(), done, planned,
                skipped.getOrDefault(day, List.of())));
        }
        return days;
    }

    // The earliest workout still planned for today or later, repeat rules
    // included (unsaved: no id).
    public Optional<ScheduledWorkout> findNextPlanned(LocalDate today) {
        return calendarPlans.next(today);
    }

    // Plans still to do on a day (the next one included).
    public long countPlannedOn(LocalDate date) {
        return calendarPlans.countPlannedOn(date);
    }
}
