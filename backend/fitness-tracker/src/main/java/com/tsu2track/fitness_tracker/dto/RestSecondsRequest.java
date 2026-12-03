package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

// PUT /profile/rest-seconds: the rest timer's length, 0:15 to 10:00.
public record RestSecondsRequest(
    @NotNull(message = "Rest time is required.")
    @Min(value = Limits.MIN_REST_SECONDS, message = Limits.REST_MESSAGE)
    @Max(value = Limits.MAX_REST_SECONDS, message = Limits.REST_MESSAGE)
    Integer seconds
) {}
