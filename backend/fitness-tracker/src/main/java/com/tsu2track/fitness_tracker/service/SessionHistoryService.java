package com.tsu2track.fitness_tracker.service;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.ApiFieldException;
import com.tsu2track.fitness_tracker.Exercise;
import com.tsu2track.fitness_tracker.ExerciseRepository;
import com.tsu2track.fitness_tracker.ExerciseSet;
import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionExercise;
import com.tsu2track.fitness_tracker.SessionExerciseRepository;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* Finished workouts: a session's summary, editing it (its exercises
   added, removed and replaced), deleting it, and resetting an exercise's
   or a workout's history. Also removing one in progress with nothing
   logged (discardIfEmpty). */
@Service
public class SessionHistoryService {
    private final SessionRepository sessionRepository;
    private final ExerciseRepository exerciseRepository;
    private final ExerciseSetRepository exerciseSetRepository;
    private final SessionExerciseRepository sessionExerciseRepository;
    private final ExerciseNotes exerciseNotes;
    private final SessionLookups lookups;
    private final SessionCleanup cleanup;

    public SessionHistoryService(SessionRepository sessionRepository,
                                 ExerciseRepository exerciseRepository,
                                 ExerciseSetRepository exerciseSetRepository,
                                 SessionExerciseRepository sessionExerciseRepository,
                                 ExerciseNotes exerciseNotes,
                                 SessionLookups lookups,
                                 SessionCleanup cleanup) {
        this.sessionRepository = sessionRepository;
        this.exerciseRepository = exerciseRepository;
        this.exerciseSetRepository = exerciseSetRepository;
        this.sessionExerciseRepository = sessionExerciseRepository;
        this.exerciseNotes = exerciseNotes;
        this.lookups = lookups;
        this.cleanup = cleanup;
    }

    @Transactional
    public void deleteSession(Long sessionId) {
        lookups.ownedSession(sessionId);
        // Its calendar entry is undone too (a repeating plan's day back to
        // planned, any other entry gone), or the calendar would still show
        // it Done.
        cleanup.removeEmptiedSession(sessionId);
        cleanup.applyPendingLogTypes();
    }

    // What resetting an exercise would delete: its sets in the account's
    // finished sessions, and how many sessions they're in.
    public record HistoryCount(int sets, int sessions) {}

    public HistoryCount countExerciseHistory(Long exerciseId) {
        List<ExerciseSet> sets = finishedSetsOf(exerciseId);
        return new HistoryCount(sets.size(), sessionIdsOf(sets).size());
    }

    /* Reset an exercise: every set of it in the account's finished sessions
       goes, in every workout, and it leaves those sessions' summaries. A
       session left with no sets at all goes too, its calendar day back to
       planned. A workout in progress is left alone, and the exercise stays
       in the library and in its workouts. A built-in's other accounts keep
       theirs.
       keepSessionId: the finished workout being edited (editing history)
       loses the exercise's sets but keeps the exercise and itself, even
       with no sets left (its page tidies it up on leaving if still empty:
       removeIfEmpty). */
    @Transactional
    public HistoryCount resetExerciseHistory(Long exerciseId, Long keepSessionId) {
        List<ExerciseSet> sets = finishedSetsOf(exerciseId);
        List<Long> sessionIds = sessionIdsOf(sets);
        if (sessionIds.isEmpty()) return new HistoryCount(0, 0);
        exerciseSetRepository.deleteByExerciseInSessions(exerciseId, sessionIds);
        List<Long> leaving = sessionIds.stream().filter(id -> !id.equals(keepSessionId)).toList();
        if (leaving.isEmpty()) return new HistoryCount(sets.size(), sessionIds.size());
        sessionExerciseRepository.deleteByExerciseInSessions(exerciseId, leaving);
        for (Long sessionId : leaving) {
            if (exerciseSetRepository.existsBySession_Id(sessionId)) continue;
            cleanup.removeEmptiedSession(sessionId);
        }
        return new HistoryCount(sets.size(), sessionIds.size());
    }

    private List<ExerciseSet> finishedSetsOf(Long exerciseId) {
        Long userId = CurrentUser.id();
        exerciseRepository.findUsable(exerciseId);
        return exerciseSetRepository.findFinishedSetsOldestFirst(exerciseId, userId);
    }

    // What resetting a workout would delete: its finished sessions and their sets.
    public HistoryCount countWorkoutHistory(Long workoutId) {
        int sessions = finishedSessionsOf(workoutId).size();
        return new HistoryCount((int) exerciseSetRepository.countFinishedInWorkout(workoutId), sessions);
    }

    /* Reset a workout: every finished session of it goes (its sets and
       summary with it), each calendar day undone like an emptied session's
       (removeEmptiedSession). The workout, its exercises and its repeat
       stay, and a session of it in progress is left alone. */
    @Transactional
    public HistoryCount resetWorkoutHistory(Long workoutId) {
        List<Long> sessionIds = finishedSessionsOf(workoutId).stream().map(Session::getId).toList();
        if (sessionIds.isEmpty()) return new HistoryCount(0, 0);
        int sets = (int) exerciseSetRepository.countFinishedInWorkout(workoutId);
        // In bulk first: a session's sets list needn't hold every set of it
        // (sets are saved on their own), so cascading alone could miss some.
        exerciseSetRepository.deleteInSessions(sessionIds);
        sessionExerciseRepository.deleteInSessions(sessionIds);
        for (Long sessionId : sessionIds) cleanup.removeEmptiedSession(sessionId);
        return new HistoryCount(sets, sessionIds.size());
    }

    private List<Session> finishedSessionsOf(Long workoutId) {
        lookups.ownedWorkout(workoutId);
        return sessionRepository.findByWorkout_IdAndFinishedTrue(workoutId);
    }

    private static List<Long> sessionIdsOf(List<ExerciseSet> sets) {
        return sets.stream().map(ExerciseSet::getSessionId).distinct().toList();
    }

    /* Leaving a finished workout's editing page (or the next app start, if
       the app closed on it): a session left with no sets goes, as Reset
       tidies the others (calendar day back to planned). True if it went;
       409 for a workout in progress: that's discardIfEmpty's, never this
       one's (see SessionController, above remove-if-empty). */
    @Transactional
    public boolean removeIfEmpty(Long sessionId) {
        lookups.finishedSession(sessionId);
        if (exerciseSetRepository.existsBySession_Id(sessionId)) return false;
        cleanup.removeEmptiedSession(sessionId);
        return true;
    }

    /* The workout in progress, finished or auto-ended with nothing logged:
       it goes rather than reaching history (a workout made at Start has
       no sets until the first is logged). True if it went; false if it has
       sets (logged on another device, say), and it stays. 409 for a
       finished one: removeIfEmpty is for those, never this (see
       SessionController, above remove-if-empty). 404 for one that's gone
       or another account's. A type change waiting on it takes effect. */
    @Transactional
    public boolean discardIfEmpty(Long sessionId) {
        Session session = lookups.ownedSession(sessionId);
        if (session.isFinished()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This workout is finished");
        }
        if (exerciseSetRepository.existsBySession_Id(sessionId)) return false;
        cleanup.removeEmptiedSession(sessionId);
        sessionRepository.flush();
        cleanup.applyPendingLogTypes();
        return true;
    }

    // One of the account's sessions (its summary shows how long it took).
    public Session findSession(Long sessionId) {
        return lookups.ownedSession(sessionId);
    }

    public List<SessionExercise> findSessionExercises(Long sessionId) {
        lookups.ownedSession(sessionId);
        List<SessionExercise> entries = sessionExerciseRepository.findBySession_IdOrderByPositionAsc(sessionId);
        // Notes on built-in exercises are per account.
        List<Exercise> exercises = new ArrayList<>();
        for (SessionExercise entry : entries) {
            if (entry.getExercise() != null) exercises.add(entry.getExercise());
        }
        exerciseNotes.show(CurrentUser.id(), exercises);
        return entries;
    }

    /* Editing history: a finished workout's exercises (its finish snapshot)
       can be added, removed and replaced. That day only: the workout's own
       list stays as it is. A live workout keeps its list on the device until
       Finish, so these are 409 for it. Each answers the session's exercises
       as they now are. */

    // At the end, in order, as they are now (type, sidedness, name...).
    // 409 if one is already in the workout; 404 for one that isn't usable.
    @Transactional
    public List<SessionExercise> addSessionExercises(Long sessionId, List<Long> exerciseIds) {
        Session session = lookups.finishedSession(sessionId);
        if (exerciseIds == null || exerciseIds.isEmpty()) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, "exerciseIds", "Pick at least one exercise");
        }
        List<SessionExercise> current = sessionExerciseRepository.findBySession_IdOrderByPositionAsc(sessionId);
        Set<Long> present = new HashSet<>();
        for (SessionExercise entry : current) present.add(entry.getExercise().getId());
        Map<Long, Exercise> usable = lookups.usableById(exerciseIds);
        Map<Long, Exercise> adding = new LinkedHashMap<>();
        for (Long id : exerciseIds) {
            if (id == null || adding.containsKey(id)) continue;
            Exercise ex = usable.get(id);
            if (ex == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Exercise not found");
            if (present.contains(id)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, ex.getName() + " is already in this workout");
            }
            adding.put(id, ex);
        }
        int position = current.isEmpty() ? 0 : current.get(current.size() - 1).getPosition() + 1;
        for (Exercise ex : adding.values()) {
            sessionExerciseRepository.save(SessionCleanup.snapshotOf(session, ex, position++));
        }
        return findSessionExercises(sessionId);
    }

    // Its sets go with it. 409 for the last one (delete the workout instead).
    @Transactional
    public List<SessionExercise> removeSessionExercise(Long sessionId, Long exerciseId) {
        lookups.finishedSession(sessionId);
        List<SessionExercise> current = sessionExerciseRepository.findBySession_IdOrderByPositionAsc(sessionId);
        inSnapshot(current, exerciseId);
        if (current.size() == 1) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A workout needs at least one exercise");
        }
        deleteFromSession(sessionId, exerciseId);
        // Close the gap in the order.
        List<SessionExercise> left = sessionExerciseRepository.findBySession_IdOrderByPositionAsc(sessionId);
        for (int i = 0; i < left.size(); i++) left.get(i).setPosition(i);
        return findSessionExercises(sessionId);
    }

    // The replacement takes its place in the order; its sets go. 409 if the
    // replacement is already in the workout.
    @Transactional
    public List<SessionExercise> replaceSessionExercise(Long sessionId, Long exerciseId, Long replacementId) {
        lookups.finishedSession(sessionId);
        List<SessionExercise> current = sessionExerciseRepository.findBySession_IdOrderByPositionAsc(sessionId);
        int position = inSnapshot(current, exerciseId).getPosition();
        Exercise replacement = exerciseRepository.findUsableNotDeleted(replacementId);
        for (SessionExercise entry : current) {
            if (entry.getExercise().getId().equals(replacementId)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, replacement.getName() + " is already in this workout");
            }
        }
        deleteFromSession(sessionId, exerciseId);
        // The bulk deletes clear what was loaded: fetch again to save.
        sessionExerciseRepository.save(SessionCleanup.snapshotOf(lookups.ownedSession(sessionId),
            exerciseRepository.findUsableNotDeleted(replacementId), position));
        return findSessionExercises(sessionId);
    }

    // An exercise's sets and record in one session (bulk deletes: the
    // session's own sets list needn't hold every set).
    private void deleteFromSession(Long sessionId, Long exerciseId) {
        exerciseSetRepository.deleteByExerciseInSessions(exerciseId, List.of(sessionId));
        sessionExerciseRepository.deleteByExerciseInSessions(exerciseId, List.of(sessionId));
    }

    private static SessionExercise inSnapshot(List<SessionExercise> entries, Long exerciseId) {
        for (SessionExercise entry : entries) {
            if (entry.getExercise().getId().equals(exerciseId)) return entry;
        }
        throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Exercise isn't in this workout");
    }
}
