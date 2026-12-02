package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;

// As CreateSetRequest: the set's LogType decides which numbers it needs.
// Every number is replaced, so a RIR left out is cleared.
public record UpdateSetRequest(
    @PositiveOrZero @DecimalMax("2000") Double weight,
    @Min(1) @Max(9999) Integer reps,
    @Min(1) @Max(59999) Integer durationSeconds,
    @Positive @DecimalMax("1000") Double distanceKm,
    @Min(0) @Max(10) Integer rir
) {}
