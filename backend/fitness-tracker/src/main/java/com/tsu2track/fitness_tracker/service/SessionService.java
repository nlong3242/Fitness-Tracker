package com.tsu2track.fitness_tracker.service;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;

import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.ScheduledWorkoutRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.Workout;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* A workout's sessions: the past ones a page at a time, the one still in
   progress, and starting one. The rest is in SetService (sets),
   SessionFinishService (finishing), SessionHistoryService (finished ones:
   editing, deleting, resetting), HomeOverviewService (Home's numbers) and
   LastTimeService ("last time"). */
@Service
public class SessionService {
    // A row on Past sessions. bestVolume: the workout's most volume (finished).
    public record PastSession(Long id, LocalDate date, boolean finished, Long durationSeconds,
                              long sets, double volume, boolean bestVolume) {}

    private final SessionRepository sessionRepository;
    private final ExerciseSetRepository exerciseSetRepository;
    private final ScheduledWorkoutRepository scheduledWorkoutRepository;
    private final SessionLookups lookups;
    private final Clock clock;

    public SessionService(SessionRepository sessionRepository,
                          ExerciseSetRepository exerciseSetRepository,
                          ScheduledWorkoutRepository scheduledWorkoutRepository,
                          SessionLookups lookups,
                          Clock clock) {
        this.sessionRepository = sessionRepository;
        this.exerciseSetRepository = exerciseSetRepository;
        this.scheduledWorkoutRepository = scheduledWorkoutRepository;
        this.lookups = lookups;
        this.clock = clock;
    }

    /* Past sessions, newest first, a page at a time: each with its sets
       and volume, and which one (finished, with any volume) has the
       workout's most volume of all, on whatever page it falls. */
    public Page<PastSession> findSessions(Long workoutId, Pageable pageable) {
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
        return page.map(s -> new PastSession(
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
}
