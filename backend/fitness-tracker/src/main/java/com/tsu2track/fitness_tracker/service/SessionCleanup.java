package com.tsu2track.fitness_tracker.service;

import java.util.List;

import org.springframework.stereotype.Component;

import com.tsu2track.fitness_tracker.Exercise;
import com.tsu2track.fitness_tracker.ExerciseRepository;
import com.tsu2track.fitness_tracker.ScheduleStatus;
import com.tsu2track.fitness_tracker.ScheduledWorkoutRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionExercise;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* What finishing and deleting sessions both do afterwards: an exercise's
   waiting type change, an emptied session and its calendar entry, and the
   finish snapshot of an exercise. */
@Component
public class SessionCleanup {
    private final SessionRepository sessionRepository;
    private final ExerciseRepository exerciseRepository;
    private final ScheduledWorkoutRepository scheduledWorkoutRepository;

    public SessionCleanup(SessionRepository sessionRepository,
                          ExerciseRepository exerciseRepository,
                          ScheduledWorkoutRepository scheduledWorkoutRepository) {
        this.sessionRepository = sessionRepository;
        this.exerciseRepository = exerciseRepository;
        this.scheduledWorkoutRepository = scheduledWorkoutRepository;
    }

    // The exercise as it is now, as this session's record of it (its history snapshot).
    static SessionExercise snapshotOf(Session session, Exercise ex, int position) {
        SessionExercise snapshot = new SessionExercise();
        snapshot.setSession(session);
        snapshot.setExercise(ex);
        snapshot.setPosition(position);
        snapshot.setName(ex.getName());
        snapshot.setCategory(ex.getCategory());
        snapshot.setPrimaryMuscleGroups(ex.getPrimaryMuscleGroups());
        snapshot.setExerciseType(ex.getExerciseType());
        snapshot.setCues(ex.getCues());
        snapshot.setUnilateral(ex.getUnilateral());
        snapshot.setLogType(ex.getLogType());
        return snapshot;
    }

    // Type changes made during a workout (Exercise.pendingLogType) take
    // effect once no workout being done still has the exercise. A built-in's
    // (BuiltInExercises) waits for every account's workouts.
    void applyPendingLogTypes() {
        applyPendingLogTypes(CurrentUser.id());
    }

    // The same for that account, with no one logged in (EmptySessionSweep).
    void applyPendingLogTypes(Long userId) {
        applyPendingLogTypes(exerciseRepository.findByUserIdAndPendingLogTypeIsNotNull(userId), userId);
        applyPendingLogTypes(exerciseRepository.findByBuiltInTrueAndPendingLogTypeIsNotNull(), null);
    }

    private void applyPendingLogTypes(List<Exercise> waiting, Long userId) {
        for (Exercise ex : waiting) {
            if (sessionRepository.existsOpenSessionWith(userId, ex.getId())) continue;
            ex.setLogType(ex.getPendingLogType());
            ex.setPendingLogType(null);
            exerciseRepository.save(ex);
        }
    }

    /* A session with nothing left in it: gone, and its calendar entry
       undone. (One still in progress has no entry yet: only finishing links
       one, so the plan it was started from just stays planned.) A repeating plan's day goes back to planned. Any other
       entry goes: finishing a workout that wasn't planned makes a Done entry
       too (SessionFinishService.completeOnCalendar), and nothing tells the
       two apart, so a day planned by hand is left unplanned rather than
       unplanned days showing up as plans. */
    void removeEmptiedSession(Long sessionId) {
        scheduledWorkoutRepository.findBySession_Id(sessionId).ifPresent(sw -> {
            if (sw.getRepeatDate() != null) {
                sw.setSession(null);
                sw.setStatus(ScheduleStatus.PLANNED);
                scheduledWorkoutRepository.save(sw);
            } else {
                scheduledWorkoutRepository.delete(sw);
            }
        });
        sessionRepository.findById(sessionId).ifPresent(sessionRepository::delete);
    }
}
