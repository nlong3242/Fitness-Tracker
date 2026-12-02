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
    // status COMPLETED and sessionId (deprecated): app builds before the
    // server ticked the calendar on Finish sent them; today's app doesn't.
    // Kept for installed builds; tests and seeding scripts use them too.
    ScheduleStatus status,
    Long sessionId,
    // Set when saving a day a repeat rule planned: that day's date.
    @InDateWindow LocalDate repeatDate
) {}
