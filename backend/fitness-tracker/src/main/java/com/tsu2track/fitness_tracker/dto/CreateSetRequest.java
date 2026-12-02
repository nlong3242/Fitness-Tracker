package com.tsu2track.fitness_tracker.dto;

import com.tsu2track.fitness_tracker.Side;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;

// Which numbers are needed depends on the exercise's LogType; SessionService
// checks that. Time is up to 999:59, what the min and sec boxes can hold;
// weight up to 2000 kg and reps up to 9999 (3-04). DecimalMax also turns
// away NaN and Infinity. RIR (reps in reserve): 0 to 10, rep sets only,
// optional.
public record CreateSetRequest(
    @PositiveOrZero @DecimalMax("2000") Double weight,
    @Min(1) @Max(9999) Integer reps,
    @Min(1) @Max(59999) Integer durationSeconds,
    @Positive @DecimalMax("1000") Double distanceKm,
    @Min(0) @Max(10) Integer rir,
    Side side
) {}
