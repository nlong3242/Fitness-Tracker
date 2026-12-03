package com.tsu2track.fitness_tracker.service;

import java.time.LocalDate;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.tsu2track.fitness_tracker.Exercise;
import com.tsu2track.fitness_tracker.ExerciseRepository;
import com.tsu2track.fitness_tracker.ExerciseSet;
import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionController;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.Workout;
import com.tsu2track.fitness_tracker.WorkoutRepository;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* "Last time": a session's sets, and the sets and totals of the time
   before, which the live workout and the summary show beside today's. */
@Service
public class LastTimeService {
    private final SessionRepository sessionRepository;
    private final WorkoutRepository workoutRepository;
    private final ExerciseRepository exerciseRepository;
    private final ExerciseSetRepository exerciseSetRepository;
    private final SessionLookups lookups;

    public LastTimeService(SessionRepository sessionRepository,
                           WorkoutRepository workoutRepository,
                           ExerciseRepository exerciseRepository,
                           ExerciseSetRepository exerciseSetRepository,
                           SessionLookups lookups) {
        this.sessionRepository = sessionRepository;
        this.workoutRepository = workoutRepository;
        this.exerciseRepository = exerciseRepository;
        this.exerciseSetRepository = exerciseSetRepository;
        this.lookups = lookups;
    }

    public Optional<SessionController.SessionTotals> findPreviousTotals(Long workoutId, Long sessionId) {
        lookups.ownedWorkout(workoutId);
        Session current = lookups.ownedSession(sessionId);
        Optional<Session> previous = sessionRepository.findPreviousSession(workoutId, current.getDate(), sessionId);
        if (!previous.isPresent()) {
            return Optional.empty();
        }

        List<ExerciseSet> sets = exerciseSetRepository.findBySession_Id(previous.get().getId());
        Set<Long> uniqueExercises = new HashSet<>();
        int repsTotal = 0;
        double volumeTotal = 0;
        int durationTotal = 0;
        double distanceTotal = 0;
        // Numbers a set's type doesn't use are 0 or null, so they add nothing.
        for (ExerciseSet set : sets) {
            uniqueExercises.add(set.getExerciseId());
            repsTotal += set.getReps();
            volumeTotal += set.getWeight() * set.getReps();
            if (set.getDurationSeconds() != null) durationTotal += set.getDurationSeconds();
            if (set.getDistanceKm() != null) distanceTotal += set.getDistanceKm();
        }

        SessionController.SessionTotals totals = new SessionController.SessionTotals();
        totals.setExercises(uniqueExercises.size());
        totals.setSets(sets.size());
        totals.setReps(repsTotal);
        totals.setVolume(volumeTotal);
        totals.setDurationSeconds(durationTotal);
        totals.setDistanceKm(distanceTotal);
        totals.setDate(previous.get().getDate());
        return Optional.of(totals);
    }

    public List<ExerciseSet> findSetsBySession(Long sessionId) {
        lookups.ownedSession(sessionId);
        return exerciseSetRepository.findBySession_Id(sessionId);
    }

    public List<ExerciseSet> findLastSets(Long workoutId, Long exerciseId, Long beforeSessionId) {
        if (workoutRepository.findByIdAndUserId(workoutId, CurrentUser.id()).isEmpty()) {
            return Collections.emptyList();
        }
        Optional<Exercise> exercise = exerciseRepository.findUsable(exerciseId, CurrentUser.id());
        if (exercise.isEmpty()) {
            return Collections.emptyList();
        }
        Optional<Before> before = before(beforeSessionId);
        if (before.isEmpty()) {
            return Collections.emptyList();
        }
        return exerciseSetRepository.findLastSetsForExercise(
            workoutId, exerciseId, exercise.get().getLogType(), beforeSessionId, before.get().date());
    }

    /* The sets of the last time the exercise was done in any workout, and
       where: for an exercise with no history in the workout being done
       (added, or swapped in), so the live workout still has "last time"
       hints and can say they come from elsewhere. Empty if never done (or
       never as its current type). beforeSessionId: as in findLastSets. */
    @Transactional(readOnly = true)
    public Optional<LastDone> findLastDone(Long exerciseId, Long beforeSessionId) {
        Optional<Exercise> exercise = exerciseRepository.findUsable(exerciseId, CurrentUser.id());
        if (exercise.isEmpty()) return Optional.empty();
        Optional<Before> before = before(beforeSessionId);
        if (before.isEmpty()) return Optional.empty();
        List<ExerciseSet> sets = exerciseSetRepository.findLastSetsInAnyWorkout(
            CurrentUser.id(), exerciseId, exercise.get().getLogType(), beforeSessionId, before.get().date());
        if (sets.isEmpty()) return Optional.empty();
        Session session = sets.get(0).getSession();
        Workout workout = session.getWorkout();
        return Optional.of(new LastDone(session.getId(), session.getDate(),
            workout != null ? workout.getId() : null, workout != null ? workout.getName() : null, sets));
    }

    public record LastDone(Long sessionId, LocalDate date, Long workoutId, String workoutName, List<ExerciseSet> sets) {}

    // "Before this session": its date, so only earlier times count (date
    // null when no session was given). Empty if it isn't one of the
    // account's sessions: then there's no last time to show.
    private record Before(LocalDate date) {}

    private Optional<Before> before(Long beforeSessionId) {
        if (beforeSessionId == null) return Optional.of(new Before(null));
        return sessionRepository.findByIdAndUserId(beforeSessionId, CurrentUser.id())
            .map(anchor -> new Before(anchor.getDate()));
    }
}
