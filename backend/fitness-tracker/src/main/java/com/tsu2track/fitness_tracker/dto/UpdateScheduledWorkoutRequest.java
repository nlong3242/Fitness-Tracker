package com.tsu2track.fitness_tracker.dto;

import java.time.LocalDate;

import com.tsu2track.fitness_tracker.ScheduleStatus;
import com.tsu2track.fitness_tracker.validation.InDateWindow;

import jakarta.validation.constraints.Size;

public record UpdateScheduledWorkoutRequest(
    @InDateWindow LocalDate date,
    ScheduleStatus status,
    @Size(max = 255) String notes,
    Long sessionId
) {}
