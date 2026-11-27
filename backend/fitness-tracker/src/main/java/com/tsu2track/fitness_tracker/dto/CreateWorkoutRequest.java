package com.tsu2track.fitness_tracker.dto;

import com.tsu2track.fitness_tracker.WorkoutType;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

// type: optional, UNCATEGORISED when left out.
public record CreateWorkoutRequest(
    @NotBlank @Size(max = 120) String name,
    WorkoutType type
) {}
