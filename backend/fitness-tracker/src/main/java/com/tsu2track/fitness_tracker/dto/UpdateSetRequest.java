package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;

// As CreateSetRequest: the set's LogType decides which numbers it needs.
// Every number is replaced, so a RIR left out is cleared.
public record UpdateSetRequest(
    @PositiveOrZero @DecimalMax(Limits.MAX_WEIGHT_KG) Double weight,
    @Min(1) @Max(Limits.MAX_REPS) Integer reps,
    @Min(1) @Max(Limits.MAX_DURATION_SECONDS) Integer durationSeconds,
    @Positive @DecimalMax(Limits.MAX_DISTANCE_KM) Double distanceKm,
    @Min(0) @Max(Limits.MAX_RIR) Integer rir
) {}
