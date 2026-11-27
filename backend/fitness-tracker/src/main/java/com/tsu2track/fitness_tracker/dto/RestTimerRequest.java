package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.NotNull;

// PUT /profile/rest-timer: start a rest after each set or not.
public record RestTimerRequest(
    @NotNull(message = "Choose on or off.")
    Boolean on
) {}
