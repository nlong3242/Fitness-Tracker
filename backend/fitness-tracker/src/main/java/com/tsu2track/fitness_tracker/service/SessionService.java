package com.tsu2track.fitness_tracker.service;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;

import com.tsu2track.fitness_tracker.ExerciseSet;
import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.ScheduledWorkout;
import com.tsu2track.fitness_tracker.ScheduledWorkoutRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionController;
import com.tsu2track.fitness_tracker.SessionExercise;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.Workout;
import com.tsu2track.fitness_tracker.dto.CreateSetRequest;
import com.tsu2track.fitness_tracker.dto.UpdateSetRequest;
import com.tsu2track.fitness_tracker.security.CurrentUser;
import com.tsu2track.fitness_tracker.service.HomeOverviewService.WeekDay;
import com.tsu2track.fitness_tracker.service.LastTimeService.LastDone;
import com.tsu2track.fitness_tracker.service.SessionFinishService.FinishCalendar;
import com.tsu2track.fitness_tracker.service.SessionHistoryService.HistoryCount;

/* A workout's sessions: the past ones a page at a time, the one still in
   progress, and starting one. The rest is in SetService (sets),
   SessionFinishService (finishing), SessionHistoryService (finished ones:
   editing, deleting, resetting), HomeOverviewService (Home's numbers) and
   LastTimeService ("last time"); for now this passes those calls on. */
@Service
public class SessionService {
    private final SessionRepository sessionRepository;
    private final ExerciseSetRepository exerciseSetRepository;
    private final ScheduledWorkoutRepository scheduledWorkoutRepository;
    private final SessionLookups lookups;
    private final SetService sets;
    private final SessionFinishService finish;
    private final SessionHistoryService history;
    private final HomeOverviewService home;
    private final LastTimeService lastTime;
    private final Clock clock;

    public SessionService(SessionRepository sessionRepository,
                          ExerciseSetRepository exerciseSetRepository,
                          ScheduledWorkoutRepository scheduledWorkoutRepository,
                          SessionLookups lookups,
                          SetService sets,
                          SessionFinishService finish,
                          SessionHistoryService history,
                          HomeOverviewService home,
                          LastTimeService lastTime,
                          Clock clock) {
        this.sessionRepository = sessionRepository;
        this.exerciseSetRepository = exerciseSetRepository;
        this.scheduledWorkoutRepository = scheduledWorkoutRepository;
        this.lookups = lookups;
        this.sets = sets;
        this.finish = finish;
        this.history = history;
        this.home = home;
        this.lastTime = lastTime;
        this.clock = clock;
    }

    /* Past sessions, newest first, a page at a time: each with its sets
       and volume, and which one (finished, with any volume) has the
       workout's most volume of all, on whatever page it falls. */
    public Page<SessionController.PastSession> findSessions(Long workoutId, Pageable pageable) {
        lookups.ownedWorkout(workoutId);
        Page<Session> page = sessionRepository.findByWorkout_IdOrderByDateDescIdDesc(workoutId, pageable);
        Map<Long, Long> sets = new HashMap<>();
        Map<Long, Double> volume = new HashMap<>();
        for (Object[] row : exerciseSetRepository.findSessionTotals(workoutId)) {
            sets.put((Long) row[0], ((Number) row[1]).longValue());
            volume.put((Long) row[0], row[2] == null ? 0.0 : ((Number) row[2]).doubleValue());
        }
        // The best: most volume among finished sessions; a tie goes to the
        // one that set it first (the lower id).
        Long best = null;
        for (Session s : sessionRepository.findByWorkout_IdAndFinishedTrue(workoutId)) {
            double v = volume.getOrDefault(s.getId(), 0.0);
            if (v <= 0) continue;
            double bestSoFar = best == null ? 0 : volume.get(best);
            if (v > bestSoFar || (v == bestSoFar && s.getId() < best)) best = s.getId();
        }
        final Long bestId = best;
        return page.map(s -> new SessionController.PastSession(
            s.getId(), s.getDate(), s.isFinished(), s.getDurationSeconds(),
            sets.getOrDefault(s.getId(), 0L),
            volume.getOrDefault(s.getId(), 0.0),
            s.getId().equals(bestId)));
    }

    /* The workout the user is still in the middle of (started, never
       finished), so the app can offer to resume it. Most recent wins. */
    public Optional<Session> findUnfinishedSession() {
        return sessionRepository.findFirstByUserIdAndFinishedFalseOrderByDateDescIdDesc(CurrentUser.id());
    }

    public Session createSession(Long workoutId) {
        return createSession(workoutId, null);
    }

    // A start time the app sends further back than this (or in the future)
    // isn't believed: the stopwatch starts now instead.
    static final long MAX_START_AGE_HOURS = 24;

    public Session createSession(Long workoutId, Instant startedAt) {
        return createSession(workoutId, startedAt, null, null);
    }

    // The phone's date for a new session is believed this many days either
    // side of the server's; further off, the server's date is used.
    static final long MAX_DATE_SKEW_DAYS = 1;

    /* startedAt: when Start was tapped on the phone, which is before this
       session exists (it's made on the first logged set).
       scheduledWorkoutId: the calendar plan it was started from. Kept only
       if it's this user's plan for this workout; otherwise ignored.
       date: the phone's own date, so the workout lands on the user's day
       whatever the server's time zone (within MAX_DATE_SKEW_DAYS).
       404 for a workout that isn't the account's. With one already in
       progress the database refuses another (V26) with a
       DataIntegrityViolationException, which SessionController answers
       with its 409. */
    public Session createSession(Long workoutId, Instant startedAt, Long scheduledWorkoutId, LocalDate date) {
        Workout workout = lookups.ownedWorkout(workoutId);
        Instant now = Instant.now(clock);
        boolean believable = startedAt != null && !startedAt.isAfter(now)
            && startedAt.isAfter(now.minus(MAX_START_AGE_HOURS, ChronoUnit.HOURS));
        Session session = new Session();
        session.setDate(sessionDate(date));
        session.setLastActivityAt(now);
        session.setStartedAt(believable ? startedAt : now);
        session.setWorkout(workout);
        if (scheduledWorkoutId != null) {
            scheduledWorkoutRepository.findByIdAndUserId(scheduledWorkoutId, CurrentUser.id())
                .filter(plan -> workoutId.equals(plan.getWorkoutId()))
                .ifPresent(plan -> session.setScheduledWorkoutId(plan.getId()));
        }
        return sessionRepository.save(session);
    }

    // The date sent by the phone if it's believable, else the server's.
    LocalDate sessionDate(LocalDate sent) {
        LocalDate server = LocalDate.now(clock);
        if (sent == null || Math.abs(ChronoUnit.DAYS.between(server, sent)) > MAX_DATE_SKEW_DAYS) return server;
        return sent;
    }

    // --- Passed on (until the callers use the services themselves) ---

    public long countFinishedInWeek(LocalDate weekStart) { return home.countFinishedInWeek(weekStart); }
    public Optional<Session> findLastFinishedSession() { return home.findLastFinishedSession(); }
    public Optional<LocalDate> lastDone(Long workoutId) { return home.lastDone(workoutId); }
    public long countSets(Session session) { return home.countSets(session); }
    public int countWeekStreak(LocalDate weekStart) { return home.countWeekStreak(weekStart); }
    public List<WeekDay> weekDays(LocalDate weekStart) { return home.weekDays(weekStart); }
    public Optional<ScheduledWorkout> findNextPlanned(LocalDate today) { return home.findNextPlanned(today); }
    public long countPlannedOn(LocalDate date) { return home.countPlannedOn(date); }

    public Session finishSession(Long sessionId, List<Long> orderedExerciseIds) {
        return finish.finishSession(sessionId, orderedExerciseIds);
    }
    public Session finishSession(Long sessionId, List<Long> orderedExerciseIds, Instant finishedAt) {
        return finish.finishSession(sessionId, orderedExerciseIds, finishedAt);
    }
    public Session finishSession(Long sessionId, List<Long> orderedExerciseIds, Instant finishedAt, FinishCalendar calendar) {
        return finish.finishSession(sessionId, orderedExerciseIds, finishedAt, calendar);
    }
    public Session finishWithExercises(Long sessionId, List<Long> exerciseIds, boolean updateWorkout, Instant finishedAt) {
        return finish.finishWithExercises(sessionId, exerciseIds, updateWorkout, finishedAt);
    }
    public Session finishWithExercises(Long sessionId, List<Long> exerciseIds, boolean updateWorkout, Instant finishedAt,
                                       FinishCalendar calendar) {
        return finish.finishWithExercises(sessionId, exerciseIds, updateWorkout, finishedAt, calendar);
    }
    public void setWorkoutList(Long workoutId, List<Long> exerciseIds) { finish.setWorkoutList(workoutId, exerciseIds); }

    public void deleteSession(Long sessionId) { history.deleteSession(sessionId); }
    public HistoryCount countExerciseHistory(Long exerciseId) { return history.countExerciseHistory(exerciseId); }
    public HistoryCount resetExerciseHistory(Long exerciseId, Long keepSessionId) {
        return history.resetExerciseHistory(exerciseId, keepSessionId);
    }
    public HistoryCount countWorkoutHistory(Long workoutId) { return history.countWorkoutHistory(workoutId); }
    public HistoryCount resetWorkoutHistory(Long workoutId) { return history.resetWorkoutHistory(workoutId); }
    public boolean removeIfEmpty(Long sessionId) { return history.removeIfEmpty(sessionId); }
    public Session findSession(Long sessionId) { return history.findSession(sessionId); }
    public List<SessionExercise> findSessionExercises(Long sessionId) { return history.findSessionExercises(sessionId); }
    public List<SessionExercise> addSessionExercises(Long sessionId, List<Long> exerciseIds) {
        return history.addSessionExercises(sessionId, exerciseIds);
    }
    public List<SessionExercise> removeSessionExercise(Long sessionId, Long exerciseId) {
        return history.removeSessionExercise(sessionId, exerciseId);
    }
    public List<SessionExercise> replaceSessionExercise(Long sessionId, Long exerciseId, Long replacementId) {
        return history.replaceSessionExercise(sessionId, exerciseId, replacementId);
    }

    public Optional<SessionController.SessionTotals> findPreviousTotals(Long workoutId, Long sessionId) {
        return lastTime.findPreviousTotals(workoutId, sessionId);
    }
    public List<ExerciseSet> findSetsBySession(Long sessionId) { return lastTime.findSetsBySession(sessionId); }
    public List<ExerciseSet> findLastSets(Long workoutId, Long exerciseId, Long beforeSessionId) {
        return lastTime.findLastSets(workoutId, exerciseId, beforeSessionId);
    }
    public Optional<LastDone> findLastDone(Long exerciseId, Long beforeSessionId) {
        return lastTime.findLastDone(exerciseId, beforeSessionId);
    }

    public ExerciseSet createSet(Long sessionId, Long exerciseId, CreateSetRequest req) {
        return sets.createSet(sessionId, exerciseId, req);
    }
    public ExerciseSet updateSet(Long setId, UpdateSetRequest req) { return sets.updateSet(setId, req); }
    public void deleteSet(Long setId) { sets.deleteSet(setId); }
}
