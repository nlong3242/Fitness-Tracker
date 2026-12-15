package com.tsu2track.fitness_tracker.dto;

import java.util.List;

import jakarta.validation.constraints.Size;

// PUT /workouts/{id}/exercise-list and POST /sessions/{id}/exercises: the ids, in order.
public class ExerciseListBody {
    @Size(max = Limits.MAX_IDS)
    private List<Long> exerciseIds;
    public List<Long> getExerciseIds() { return exerciseIds; }
    public void setExerciseIds(List<Long> exerciseIds) { this.exerciseIds = exerciseIds; }
}
