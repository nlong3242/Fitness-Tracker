package com.tsu2track.fitness_tracker.dto;

import java.time.LocalDate;

import com.tsu2track.fitness_tracker.validation.InDateWindow;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

/* PUT /profile/step-goal: the daily step goal, 1,000 to 50,000 in steps
   of 500 (the 500 is checked by ProfileService.saveStepGoal, so the error
   is on "steps" too), counting from `from` (the app's today; the
   server's when not sent, and kept within a day of it, so a change can't
   be backdated). */
public record StepGoalRequest(
    @NotNull(message = "Step goal is required.")
    @Min(value = 1000, message = StepGoalRequest.MESSAGE)
    @Max(value = 50000, message = StepGoalRequest.MESSAGE)
    Integer steps,

    @InDateWindow
    LocalDate from
) {
    public static final String MESSAGE = "Step goal must be between 1,000 and 50,000, in steps of 500.";
}
