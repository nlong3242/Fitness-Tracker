package com.tsu2track.fitness_tracker.service;

import java.time.Clock;
import java.time.Instant;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.ApiFieldException;
import com.tsu2track.fitness_tracker.Exercise;
import com.tsu2track.fitness_tracker.ExerciseRepository;
import com.tsu2track.fitness_tracker.ExerciseSet;
import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.LogType;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionExercise;
import com.tsu2track.fitness_tracker.SessionExerciseRepository;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.dto.CreateSetRequest;
import com.tsu2track.fitness_tracker.dto.UpdateSetRequest;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* Logging, changing and deleting a set, in a live workout or a finished
   one being edited (editing history). Each saves on its own, without a
   transaction around it. */
@Service
public class SetService {
    private final ExerciseSetRepository exerciseSetRepository;
    private final ExerciseRepository exerciseRepository;
    private final SessionExerciseRepository sessionExerciseRepository;
    private final SessionRepository sessionRepository;
    private final SessionLookups lookups;
    private final Clock clock;

    public SetService(ExerciseSetRepository exerciseSetRepository,
                      ExerciseRepository exerciseRepository,
                      SessionExerciseRepository sessionExerciseRepository,
                      SessionRepository sessionRepository,
                      SessionLookups lookups,
                      Clock clock) {
        this.exerciseSetRepository = exerciseSetRepository;
        this.exerciseRepository = exerciseRepository;
        this.sessionExerciseRepository = sessionExerciseRepository;
        this.sessionRepository = sessionRepository;
        this.lookups = lookups;
        this.clock = clock;
    }

    // 404 for a session that isn't the account's, or an exercise it can't use.
    public ExerciseSet createSet(Long sessionId, Long exerciseId, CreateSetRequest req) {
        Session session = lookups.ownedSession(sessionId);
        Exercise exercise = exerciseRepository.findUsable(exerciseId);
        /* A finished workout can be edited (editing history), but only
           its own exercises, as they were logged: the finish snapshot's
           type and sidedness, not the exercise's current ones. A whole
           exercise is added first (addSessionExercises). */
        LogType logType = exercise.getLogType();
        Boolean unilateral = exercise.getUnilateral();
        if (session.isFinished()) {
            SessionExercise snapshot = sessionExerciseRepository
                .findFirstBySession_IdAndExercise_Id(sessionId, exerciseId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "Exercise isn't in this workout"));
            logType = snapshot.getLogType();
            unilateral = snapshot.getUnilateral();
        }
        boolean isUnilateral = Boolean.TRUE.equals(unilateral);
        if (isUnilateral && req.side() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Side is required for unilateral exercises");
        }
        if (!isUnilateral && req.side() != null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Side must not be set for bilateral exercises");
        }
        ExerciseSet set = new ExerciseSet();
        set.setLogType(logType);
        setNumbers(set, req.weight(), req.reps(), req.durationSeconds(), req.distanceKm(), req.rir());
        set.setSide(req.side());
        set.setExercise(exercise);
        set.setSession(session);
        touch(session);
        return exerciseSetRepository.save(set);
    }

    // 404 for a set that isn't in one of the account's sessions (or is gone).
    public ExerciseSet updateSet(Long setId, UpdateSetRequest req) {
        ExerciseSet set = ownedSet(setId);
        setNumbers(set, req.weight(), req.reps(), req.durationSeconds(), req.distanceKm(), req.rir());
        if (set.getSession() != null) touch(set.getSession());
        return exerciseSetRepository.save(set);
    }

    // 404 as for updateSet, a set already deleted included.
    public void deleteSet(Long setId) {
        ExerciseSet set = ownedSet(setId);
        if (set.getSession() != null) touch(set.getSession());
        exerciseSetRepository.delete(set);
    }

    /* Which of these set ids are this account's and still there: the app's
       video tidy-up (frontend utils/setVideo.js) deletes the videos of the
       rest. Another account's id is left out, exactly like a deleted one,
       so nothing about other accounts can be learned from it. */
    public List<Long> existingSetIds(List<Long> ids) {
        if (ids.isEmpty()) return List.of();
        return exerciseSetRepository.findOwnedIds(ids.stream().distinct().toList(), CurrentUser.id())
            .stream().sorted().toList();
    }

    private ExerciseSet ownedSet(Long setId) {
        return exerciseSetRepository.findByIdAndSession_UserId(setId, CurrentUser.id())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Set not found"));
    }

    /* Puts the numbers on a set, checked against its logType: each type
       needs its own numbers and takes no others. Optional: Distance &
       time's distance, Weight & distance's time and Weight & time's weight.
       Unused (or left out) weight and reps are stored as 0. RIR: rep sets
       only, and optional there. */
    private static void setNumbers(ExerciseSet set, Double weight, Integer reps,
                                   Integer durationSeconds, Double distanceKm, Integer rir) {
        LogType type = set.getLogType();
        boolean carried = type == LogType.WEIGHT_DISTANCE;
        boolean held = type == LogType.WEIGHT_TIME;
        boolean weighted = type == LogType.WEIGHT_REPS || carried || held;
        boolean counted = type == LogType.WEIGHT_REPS || type == LogType.REPS;
        boolean timed = type == LogType.TIME || type == LogType.DISTANCE_TIME || carried || held;
        boolean distanced = type == LogType.DISTANCE_TIME || carried;
        checkNumber("weight", weight, weighted, !held, type);
        checkNumber("reps", reps, counted, true, type);
        checkNumber("durationSeconds", durationSeconds, timed, !carried, type);
        checkNumber("distanceKm", distanceKm, distanced, carried, type);
        checkNumber("rir", rir, counted, false, type);
        set.setWeight(weighted && weight != null ? weight : 0);
        set.setReps(counted ? reps : 0);
        set.setDurationSeconds(durationSeconds);
        set.setDistanceKm(distanceKm);
        set.setRir(rir);
    }

    private static void checkNumber(String field, Object value, boolean used, boolean required, LogType type) {
        if (used && required && value == null) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, field, "is required for " + type);
        }
        if (!used && value != null) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, field, "must be empty for " + type);
        }
    }

    // Any set change counts as activity on its session (see Session.lastActivityAt).
    // A finished workout edited later (editing history) isn't active again.
    private void touch(Session session) {
        if (session.isFinished()) return;
        session.setLastActivityAt(Instant.now(clock));
        sessionRepository.save(session);
    }
}
