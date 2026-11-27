package com.tsu2track.fitness_tracker.service;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.RepeatDayClearedRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.Workout;
import com.tsu2track.fitness_tracker.WorkoutController;
import com.tsu2track.fitness_tracker.WorkoutExerciseRepository;
import com.tsu2track.fitness_tracker.WorkoutRepeatRepository;
import com.tsu2track.fitness_tracker.WorkoutRepository;
import com.tsu2track.fitness_tracker.WorkoutType;
import com.tsu2track.fitness_tracker.security.CurrentUser;

@Service
public class WorkoutService {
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

    public List<WorkoutController.WorkoutSummary> findAllSummaries() {
        Long userId = CurrentUser.id();
        Map<Long, LocalDate> lastDone = new HashMap<>();
        for (Object[] row : sessionRepository.findLastFinishedDates(userId)) {
            lastDone.put((Long) row[0], (LocalDate) row[1]);
        }
        Set<Long> inProgress = new HashSet<>(sessionRepository.findWorkoutIdsInProgress(userId));
        return workoutRepository.findByUserIdOrderByIdAsc(userId).stream()
            .map(w -> toSummary(w, lastDone.get(w.getId()), inProgress.contains(w.getId())))
            .collect(Collectors.toList());
    }

    public WorkoutController.WorkoutSummary create(String name, WorkoutType type) {
        Workout workout = new Workout(name);
        if (type != null) workout.setType(type);
        return toSummary(workoutRepository.save(workout), null, false);
    }

    @Transactional
    public WorkoutController.WorkoutSummary setType(Long id, WorkoutType type) {
        Long userId = CurrentUser.id();
        Workout workout = workoutRepository.findByIdAndUserId(id, userId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Workout not found"));
        workout.setType(type);
        Workout saved = workoutRepository.save(workout);
        LocalDate lastDone = sessionRepository.findFirstByUserIdAndWorkout_IdAndFinishedTrueOrderByDateDescIdDesc(userId, id)
            .map(Session::getDate).orElse(null);
        return toSummary(saved, lastDone, sessionRepository.findWorkoutIdsInProgress(userId).contains(id));
    }

    @Transactional
    public void delete(Long id) {
        Workout workout = workoutRepository.findByIdAndUserId(id, CurrentUser.id())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Workout not found"));
        // Explicitly, not only by cascade: a Workout already loaded before its
        // rules were added wouldn't know about them.
        workoutRepeatRepository.deleteAll(workoutRepeatRepository.findByWorkout_IdOrderByStartDateAsc(id));
        repeatDayClearedRepository.deleteAll(repeatDayClearedRepository.findByWorkout_Id(id));
        workoutRepository.delete(workout);
    }

    private WorkoutController.WorkoutSummary toSummary(Workout w, LocalDate lastDone, boolean inProgress) {
        return new WorkoutController.WorkoutSummary(
            w.getId(),
            w.getName(),
            workoutExerciseRepository.countLiveByWorkoutId(w.getId()),
            w.getType(),
            lastDone,
            inProgress
        );
    }
}
