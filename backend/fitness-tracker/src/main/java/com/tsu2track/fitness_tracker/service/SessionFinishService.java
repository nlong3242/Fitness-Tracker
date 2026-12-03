package com.tsu2track.fitness_tracker.service;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.tsu2track.fitness_tracker.ApiFieldException;
import com.tsu2track.fitness_tracker.Exercise;
import com.tsu2track.fitness_tracker.ExerciseRepository;
import com.tsu2track.fitness_tracker.ExerciseSet;
import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.ScheduleStatus;
import com.tsu2track.fitness_tracker.ScheduledWorkout;
import com.tsu2track.fitness_tracker.ScheduledWorkoutRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionExerciseRepository;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.Workout;
import com.tsu2track.fitness_tracker.WorkoutExercise;
import com.tsu2track.fitness_tracker.WorkoutExerciseRepository;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* Finishing a workout: the end time, the history snapshot, the calendar
   ticked off, and the workout's own list when the user updates it from
   now on. */
@Service
public class SessionFinishService {
    private final SessionRepository sessionRepository;
    private final ExerciseRepository exerciseRepository;
    private final ExerciseSetRepository exerciseSetRepository;
    private final SessionExerciseRepository sessionExerciseRepository;
    private final WorkoutExerciseRepository workoutExerciseRepository;
    private final ScheduledWorkoutRepository scheduledWorkoutRepository;
    private final CalendarPlans calendarPlans;
    private final SessionLookups lookups;
    private final SessionCleanup cleanup;
    private final Clock clock;

    public SessionFinishService(SessionRepository sessionRepository,
                                ExerciseRepository exerciseRepository,
                                ExerciseSetRepository exerciseSetRepository,
                                SessionExerciseRepository sessionExerciseRepository,
                                WorkoutExerciseRepository workoutExerciseRepository,
                                ScheduledWorkoutRepository scheduledWorkoutRepository,
                                CalendarPlans calendarPlans,
                                SessionLookups lookups,
                                SessionCleanup cleanup,
                                Clock clock) {
        this.sessionRepository = sessionRepository;
        this.exerciseRepository = exerciseRepository;
        this.exerciseSetRepository = exerciseSetRepository;
        this.sessionExerciseRepository = sessionExerciseRepository;
        this.workoutExerciseRepository = workoutExerciseRepository;
        this.scheduledWorkoutRepository = scheduledWorkoutRepository;
        this.calendarPlans = calendarPlans;
        this.lookups = lookups;
        this.cleanup = cleanup;
        this.clock = clock;
    }

    // The overloads carry @Transactional too: a call within the class skips
    // the proxy, so the one they call would run without a transaction.
    @Transactional
    public Session finishSession(Long sessionId, List<Long> orderedExerciseIds) {
        return finishSession(sessionId, orderedExerciseIds, null, null);
    }

    @Transactional
    public Session finishSession(Long sessionId, List<Long> orderedExerciseIds, Instant finishedAt) {
        return finishSession(sessionId, orderedExerciseIds, finishedAt, null);
    }

    /* Finish also ticks the workout off on the calendar (completeOnCalendar)
       when the app asks: scheduledWorkoutId is the plan it was started from,
       or null. Asked for, so an older app that still does it itself after
       finishing doesn't get a second Done entry. */
    public record FinishCalendar(Long scheduledWorkoutId) {}

    /* finishedAt: when the workout ended, if not now. Auto-end sends the
       last activity, so the hours it sat idle don't count. Kept between
       the start and now. calendar: null to leave the calendar alone. */
    @Transactional
    public Session finishSession(Long sessionId, List<Long> orderedExerciseIds, Instant finishedAt, FinishCalendar calendar) {
        Optional<Session> claimed = claimFinish(sessionId);
        if (claimed.isEmpty()) return lookups.ownedSession(sessionId);
        Session session = claimed.get();
        Long workoutId = session.getWorkoutId();
        List<WorkoutExercise> currentJoins = workoutExerciseRepository.findLiveByWorkoutId(workoutId);

        Map<Long, Exercise> currentById = new LinkedHashMap<>();
        for (WorkoutExercise we : currentJoins) {
            currentById.put(we.getExercise().getId(), we.getExercise());
        }

        Map<Long, Exercise> exercisesById = new LinkedHashMap<>();
        if (orderedExerciseIds != null) {
            for (Long id : orderedExerciseIds) {
                Exercise ex = currentById.get(id);
                if (ex != null) exercisesById.put(id, ex);
            }
            for (Map.Entry<Long, Exercise> e : currentById.entrySet()) {
                if (!exercisesById.containsKey(e.getKey())) {
                    exercisesById.put(e.getKey(), e.getValue());
                }
            }
        } else {
            exercisesById.putAll(currentById);
        }
        return writeFinish(session, exercisesById, finishedAt, calendar);
    }

    /* Finish with exactly the exercises done today, in order: the live
       workout's list after exercises were added, replaced or removed. Ids
       that aren't usable (another account's, deleted, unknown) are skipped.
       updateWorkout: the workout's own list becomes this one, from now on;
       otherwise the workout is left as it was ("today only"). */
    @Transactional
    public Session finishWithExercises(Long sessionId, List<Long> exerciseIds, boolean updateWorkout, Instant finishedAt) {
        return finishWithExercises(sessionId, exerciseIds, updateWorkout, finishedAt, null);
    }

    @Transactional
    public Session finishWithExercises(Long sessionId, List<Long> exerciseIds, boolean updateWorkout, Instant finishedAt,
                                       FinishCalendar calendar) {
        Optional<Session> claimed = claimFinish(sessionId);
        if (claimed.isEmpty()) return lookups.ownedSession(sessionId);
        Session session = claimed.get();
        Map<Long, Exercise> exercisesById = lookups.usableInOrder(exerciseIds);
        // An empty list would leave the workout with nothing in it.
        if (updateWorkout && !exercisesById.isEmpty()) {
            setWorkoutExercises(session.getWorkout(), new ArrayList<>(exercisesById.values()));
        }
        return writeFinish(session, exercisesById, finishedAt, calendar);
    }

    /* Marks the account's session finished with one statement that changes
       it only while it's still open, so of two finishes at once (a double
       tap, two devices) exactly one goes on to write the history snapshot;
       the other waits for it on the row, then changes nothing. Answers the
       session (now finished) to the one that did; empty if it was already
       finished or isn't the account's (the caller's ownedSession then
       answers it, or 404). */
    private Optional<Session> claimFinish(Long sessionId) {
        if (sessionRepository.markFinished(sessionId, CurrentUser.id()) == 0) return Optional.empty();
        return Optional.of(lookups.ownedSession(sessionId));
    }

    /* "Update the workout from now on" when nothing was logged, so there's
       no session to finish: the workout's list becomes exactly these, in
       order, with the same rules as finishWithExercises. 400 if none of
       them is usable (the workout would be left empty). */
    @Transactional
    public void setWorkoutList(Long workoutId, List<Long> exerciseIds) {
        Workout workout = lookups.ownedWorkout(workoutId);
        Map<Long, Exercise> exercises = lookups.usableInOrder(exerciseIds == null ? List.of() : exerciseIds);
        if (exercises.isEmpty()) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, "exerciseIds", "A workout needs at least one exercise");
        }
        setWorkoutExercises(workout, new ArrayList<>(exercises.values()));
    }

    /* Makes the workout's list exactly these, in order. Links that stay
       keep their row (only the position changes); the rest are removed. */
    private void setWorkoutExercises(Workout workout, List<Exercise> exercises) {
        Map<Long, WorkoutExercise> current = new HashMap<>();
        for (WorkoutExercise we : workoutExerciseRepository.findLiveByWorkoutId(workout.getId())) {
            current.put(we.getExercise().getId(), we);
        }
        Set<Long> keep = new HashSet<>();
        for (Exercise ex : exercises) keep.add(ex.getId());
        for (Map.Entry<Long, WorkoutExercise> e : current.entrySet()) {
            if (!keep.contains(e.getKey())) workoutExerciseRepository.delete(e.getValue());
        }
        workoutExerciseRepository.flush();
        for (int i = 0; i < exercises.size(); i++) {
            Exercise ex = exercises.get(i);
            WorkoutExercise link = current.get(ex.getId());
            if (link != null) link.setPosition(i);
            else workoutExerciseRepository.save(new WorkoutExercise(workout, ex, i));
        }
    }

    // The end of both finishes: the end time, the history snapshot (the
    // given exercises, then any other with a set logged today), finished.
    private Session writeFinish(Session session, Map<Long, Exercise> exercisesById, Instant finishedAt, FinishCalendar calendar) {
        Instant now = Instant.now(clock);
        Instant end = finishedAt == null || finishedAt.isAfter(now) ? now : finishedAt;
        if (session.getStartedAt() != null && end.isBefore(session.getStartedAt())) end = session.getStartedAt();
        session.setFinishedAt(end);

        // In the order of their sets; loaded in one query.
        List<Long> logged = new ArrayList<>();
        for (ExerciseSet set : exerciseSetRepository.findBySession_Id(session.getId())) {
            Long exId = set.getExerciseId();
            if (exId != null && !exercisesById.containsKey(exId) && !logged.contains(exId)) logged.add(exId);
        }
        if (!logged.isEmpty()) {
            Map<Long, Exercise> found = new HashMap<>();
            for (Exercise ex : exerciseRepository.findAllById(logged)) found.put(ex.getId(), ex);
            for (Long exId : logged) {
                if (found.containsKey(exId)) exercisesById.put(exId, found.get(exId));
            }
        }

        int position = 0;
        for (Exercise ex : exercisesById.values()) {
            sessionExerciseRepository.save(SessionCleanup.snapshotOf(session, ex, position++));
        }

        session.setFinished(true);
        Session saved = sessionRepository.save(session);
        cleanup.applyPendingLogTypes();
        if (calendar != null) completeOnCalendar(saved, calendar.scheduledWorkoutId());
        return saved;
    }

    /* The calendar after a finish, in the same transaction (the app did this
       itself, a request at a time, until finishing became one request):
       - started from a plan (scheduledWorkoutId): that entry becomes
         COMPLETED, linked to the session. If it has gone since (the repeat
         was stopped), as if started without one.
       - the same workout PLANNED or SKIPPED that day and not yet done (the
         plan): it becomes COMPLETED and linked, so the calendar shows what
         happened instead of a plan next to a completion.
       - a repeat rule's day nobody has saved (no id): a COMPLETED entry
         with its repeatDate, so the rule stops drawing that day.
       - otherwise a new COMPLETED entry. An existing COMPLETED one belongs
         to another session (the same workout twice in a day). */
    private void completeOnCalendar(Session session, Long scheduledWorkoutId) {
        Workout workout = session.getWorkout();
        if (workout == null || session.getDate() == null) return;
        if (scheduledWorkoutId != null) {
            Optional<ScheduledWorkout> plan = scheduledWorkoutRepository.findByIdAndUserId(scheduledWorkoutId, CurrentUser.id());
            if (plan.isPresent()) {
                markDone(plan.get(), session);
                return;
            }
        }
        ScheduledWorkout match = calendarPlans.on(session.getDate()).stream()
            .filter(s -> workout.getId().equals(s.getWorkoutId())
                && s.getStatus() != ScheduleStatus.COMPLETED && s.getSessionId() == null)
            .findFirst().orElse(null);
        if (match != null && match.getId() != null) {
            markDone(match, session);
            return;
        }
        ScheduledWorkout done = new ScheduledWorkout();
        done.setDate(session.getDate());
        done.setWorkout(workout);
        done.setRepeatDate(match != null ? match.getRepeatDate() : null);
        markDone(done, session);
    }

    private void markDone(ScheduledWorkout entry, Session session) {
        entry.setStatus(ScheduleStatus.COMPLETED);
        entry.setSession(session);
        scheduledWorkoutRepository.save(entry);
    }
}
