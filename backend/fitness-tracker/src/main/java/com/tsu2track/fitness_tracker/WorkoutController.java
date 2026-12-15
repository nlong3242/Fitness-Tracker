package com.tsu2track.fitness_tracker;

import java.util.List;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.tsu2track.fitness_tracker.dto.CreateWorkoutRequest;
import com.tsu2track.fitness_tracker.dto.UpdateWorkoutRequest;
import com.tsu2track.fitness_tracker.service.WorkoutService;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/workouts")
public class WorkoutController {

    private final WorkoutService workoutService;

    public WorkoutController(WorkoutService workoutService) {
        this.workoutService = workoutService;
    }

    @GetMapping
    public List<WorkoutService.WorkoutSummary> getAllWorkouts() {
        return workoutService.findAllSummaries();
    }

    @PostMapping
    public WorkoutService.WorkoutSummary createWorkout(@RequestBody @Valid CreateWorkoutRequest req) {
        return workoutService.create(req.name(), req.type());
    }

    // The workout's type (the only field changed this way for now).
    @PatchMapping("/{id}")
    public WorkoutService.WorkoutSummary updateWorkout(@PathVariable Long id, @RequestBody @Valid UpdateWorkoutRequest req) {
        return workoutService.setType(id, req.type());
    }

    @DeleteMapping("/{id}")
    public void deleteWorkout(@PathVariable Long id) {
        workoutService.delete(id);
    }
}
