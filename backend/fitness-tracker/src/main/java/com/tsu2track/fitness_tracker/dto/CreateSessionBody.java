package com.tsu2track.fitness_tracker.dto;

import java.time.Instant;
import java.time.LocalDate;

// POST /workouts/{id}/sessions. startedAt (optional): when Start was tapped, for the workout stopwatch.
// scheduledWorkoutId (optional): the calendar plan it was started from.
// date (optional): the phone's date, used within a day of the server's
// (SessionService.MAX_DATE_SKEW_DAYS).
public class CreateSessionBody {
    private Instant startedAt;
    private Long scheduledWorkoutId;
    private LocalDate date;
    public Instant getStartedAt() { return startedAt; }
    public void setStartedAt(Instant startedAt) { this.startedAt = startedAt; }
    public Long getScheduledWorkoutId() { return scheduledWorkoutId; }
    public void setScheduledWorkoutId(Long scheduledWorkoutId) { this.scheduledWorkoutId = scheduledWorkoutId; }
    public LocalDate getDate() { return date; }
    public void setDate(LocalDate date) { this.date = date; }
}
