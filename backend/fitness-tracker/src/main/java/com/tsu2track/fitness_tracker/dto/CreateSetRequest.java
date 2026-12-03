package com.tsu2track.fitness_tracker.dto;

import com.tsu2track.fitness_tracker.Side;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;

// Which numbers are needed depends on the exercise's LogType; SessionService
// checks that. The limits are in Limits; DecimalMax also turns away NaN and
// Infinity. RIR: rep sets only, optional.
public record CreateSetRequest(
    @PositiveOrZero @DecimalMax(Limits.MAX_WEIGHT_KG) Double weight,
    @Min(1) @Max(Limits.MAX_REPS) Integer reps,
    @Min(1) @Max(Limits.MAX_DURATION_SECONDS) Integer durationSeconds,
    @Positive @DecimalMax(Limits.MAX_DISTANCE_KM) Double distanceKm,
    @Min(0) @Max(Limits.MAX_RIR) Integer rir,
    Side side
) {}
