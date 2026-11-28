package com.tsu2track.fitness_tracker.dto;

import java.time.LocalDate;

import com.tsu2track.fitness_tracker.ScheduleStatus;
import com.tsu2track.fitness_tracker.validation.InDateWindow;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record CreateScheduledWorkoutRequest(
    @NotNull @InDateWindow LocalDate date,
    @NotNull Long workoutId,
    @Size(max = 255) String notes,
    ScheduleStatus status,
    Long sessionId,
    // Set when saving a day a repeat rule planned: that day's date.
    @InDateWindow LocalDate repeatDate
) {}
