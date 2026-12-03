package com.tsu2track.fitness_tracker.service;

import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.Exercise;
import com.tsu2track.fitness_tracker.ExerciseRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.Workout;
import com.tsu2track.fitness_tracker.WorkoutRepository;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* The account's workouts, sessions and usable exercises, as the session
   services look them up: another account's is "not found", same as a
   missing one. */
@Component
public class SessionLookups {
    private final SessionRepository sessionRepository;
    private final WorkoutRepository workoutRepository;
    private final ExerciseRepository exerciseRepository;

    public SessionLookups(SessionRepository sessionRepository,
                          WorkoutRepository workoutRepository,
                          ExerciseRepository exerciseRepository) {
        this.sessionRepository = sessionRepository;
        this.workoutRepository = workoutRepository;
        this.exerciseRepository = exerciseRepository;
    }

    // Another account's workout or session is "not found", same as a missing one.
    Workout ownedWorkout(Long workoutId) {
        return workoutRepository.findOwned(workoutId);
    }

    Session ownedSession(Long sessionId) {
        return sessionRepository.findByIdAndUserId(sessionId, CurrentUser.id())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Session not found"));
    }

    Session finishedSession(Long sessionId) {
        Session session = ownedSession(sessionId);
        if (!session.isFinished()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This workout is still in progress");
        }
        return session;
    }

    // The ids' exercises in order, skipping repeats and any that aren't
    // usable (another account's, deleted, unknown).
    Map<Long, Exercise> usableInOrder(List<Long> exerciseIds) {
        Map<Long, Exercise> usable = usableById(exerciseIds);
        Map<Long, Exercise> exercisesById = new LinkedHashMap<>();
        for (Long id : exerciseIds) {
            Exercise ex = id == null ? null : usable.get(id);
            if (ex != null) exercisesById.putIfAbsent(id, ex);
        }
        return exercisesById;
    }

    /* The usable ones of these ids (the account's own or built-in, not
       deleted: as usableExercise), in one query however many there are
       (SessionController caps a list at MAX_IDS). */
    Map<Long, Exercise> usableById(Collection<Long> ids) {
        Set<Long> wanted = new HashSet<>(ids);
        wanted.remove(null);
        Map<Long, Exercise> usable = new HashMap<>();
        if (wanted.isEmpty()) return usable;
        Long userId = CurrentUser.id();
        for (Exercise ex : exerciseRepository.findAllById(wanted)) {
            boolean theirs = ex.isBuiltIn() || userId.equals(ex.getUserId());
            if (theirs && !ex.isDeleted()) usable.put(ex.getId(), ex);
        }
        return usable;
    }
}
