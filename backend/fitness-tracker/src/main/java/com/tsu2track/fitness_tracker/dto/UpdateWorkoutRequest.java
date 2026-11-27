package com.tsu2track.fitness_tracker.dto;

import com.tsu2track.fitness_tracker.WorkoutType;

import jakarta.validation.constraints.NotNull;

public record UpdateWorkoutRequest(
    @NotNull WorkoutType type
) {}
