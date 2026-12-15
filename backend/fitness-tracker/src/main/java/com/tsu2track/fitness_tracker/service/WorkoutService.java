package com.tsu2track.fitness_tracker.service;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.tsu2track.fitness_tracker.RepeatDayClearedRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.Workout;
import com.tsu2track.fitness_tracker.WorkoutExerciseRepository;
import com.tsu2track.fitness_tracker.WorkoutRepeatRepository;
import com.tsu2track.fitness_tracker.WorkoutRepository;
import com.tsu2track.fitness_tracker.WorkoutType;
import com.tsu2track.fitness_tracker.security.CurrentUser;

@Service
public class WorkoutService {
    /* Wire-shape for /workouts. The plain Workout entity hides
       workoutExercises with @JsonIgnore (to avoid pulling the whole join
       graph every request), so we surface the count separately for UIs
       that need to gate "Start" on a non-empty workout. */
    // lastDone: the date it was last finished (null: never).
    // inProgress: it's the workout being done right now.
    public record WorkoutSummary(Long id, String name, long exerciseCount,
                                 WorkoutType type, LocalDate lastDone, boolean inProgress) {}

    private final WorkoutRepository workoutRepository;
    private final WorkoutExerciseRepository workoutExerciseRepository;
    private final WorkoutRepeatRepository workoutRepeatRepository;
    private final RepeatDayClearedRepository repeatDayClearedRepository;
    private final SessionRepository sessionRepository;

    public WorkoutService(WorkoutRepository workoutRepository,
                          WorkoutExerciseRepository workoutExerciseRepository,
                          WorkoutRepeatRepository workoutRepeatRepository,
                          RepeatDayClearedRepository repeatDayClearedRepository,
                          SessionRepository sessionRepository) {
        this.workoutRepository = workoutRepository;
        this.workoutExerciseRepository = workoutExerciseRepository;
        this.workoutRepeatRepository = workoutRepeatRepository;
        this.repeatDayClearedRepository = repeatDayClearedRepository;
        this.sessionRepository = sessionRepository;
    }

    public List<WorkoutSummary> findAllSummaries() {
        Long userId = CurrentUser.id();
        Map<Long, LocalDate> lastDone = new HashMap<>();
        for (Object[] row : sessionRepository.findLastFinishedDates(userId)) {
            lastDone.put((Long) row[0], (LocalDate) row[1]);
        }
        Set<Long> inProgress = new HashSet<>(sessionRepository.findWorkoutIdsInProgress(userId));
        return workoutRepository.findByUserIdOrderByIdAsc(userId).stream()
            .map(w -> toSummary(w, lastDone.get(w.getId()), inProgress.contains(w.getId())))
            .toList();
    }

    public WorkoutSummary create(String name, WorkoutType type) {
        Workout workout = new Workout(name);
        if (type != null) workout.setType(type);
        return toSummary(workoutRepository.save(workout), null, false);
    }

    @Transactional
    public WorkoutSummary setType(Long id, WorkoutType type) {
        Long userId = CurrentUser.id();
        Workout workout = workoutRepository.findOwned(id);
        workout.setType(type);
        Workout saved = workoutRepository.save(workout);
        LocalDate lastDone = sessionRepository.findFirstByUserIdAndWorkout_IdAndFinishedTrueOrderByDateDescIdDesc(userId, id)
            .map(Session::getDate).orElse(null);
        return toSummary(saved, lastDone, sessionRepository.findWorkoutIdsInProgress(userId).contains(id));
    }

    @Transactional
    public void delete(Long id) {
        Workout workout = workoutRepository.findOwned(id);
        // Explicitly, not only by cascade: a Workout already loaded before its
        // rules were added wouldn't know about them.
        workoutRepeatRepository.deleteAll(workoutRepeatRepository.findByWorkout_IdOrderByStartDateAsc(id));
        repeatDayClearedRepository.deleteAll(repeatDayClearedRepository.findByWorkout_Id(id));
        workoutRepository.delete(workout);
    }

    private WorkoutSummary toSummary(Workout w, LocalDate lastDone, boolean inProgress) {
        return new WorkoutSummary(
            w.getId(),
            w.getName(),
            workoutExerciseRepository.countLiveByWorkoutId(w.getId()),
            w.getType(),
            lastDone,
            inProgress
        );
    }
}
