package com.tsu2track.fitness_tracker;

import java.time.LocalDate;
import java.util.List;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.dto.CreateScheduledWorkoutRequest;
import com.tsu2track.fitness_tracker.dto.UpdateScheduledWorkoutRequest;
import com.tsu2track.fitness_tracker.service.ScheduleService;
import com.tsu2track.fitness_tracker.service.WorkoutRepeats;
import com.tsu2track.fitness_tracker.validation.DateWindow;

import jakarta.validation.Valid;

// The calendar's endpoints; the rules are in ScheduleService.
@RestController
@RequestMapping("/scheduled-workouts")
public class ScheduledWorkoutController {

    // Repeat rules are expanded day by day, so a range is capped.
    private static final long MAX_RANGE_DAYS = WorkoutRepeats.MAX_EXPANSION_DAYS;

    private final ScheduleService scheduleService;
    private final DateWindow dateWindow;

    public ScheduledWorkoutController(ScheduleService scheduleService, DateWindow dateWindow) {
        this.scheduleService = scheduleService;
        this.dateWindow = dateWindow;
    }

    @GetMapping
    public List<ScheduledWorkout> getInRange(
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to
    ) {
        dateWindow.check("from", from);
        dateWindow.check("to", to);
        if (to.isBefore(from)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "'to' must be on or after 'from'");
        }
        if (from.plusDays(MAX_RANGE_DAYS).isBefore(to)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The range can be at most " + MAX_RANGE_DAYS + " days");
        }
        return scheduleService.between(from, to);
    }

    @GetMapping("/by-date/{date}")
    public List<ScheduledWorkout> getByDate(
        @PathVariable @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date
    ) {
        return scheduleService.on(dateWindow.check("date", date));
    }

    @PostMapping
    public ScheduledWorkout create(@RequestBody @Valid CreateScheduledWorkoutRequest body) {
        return scheduleService.create(body);
    }

    @PatchMapping("/{id}")
    public ScheduledWorkout update(@PathVariable Long id, @RequestBody @Valid UpdateScheduledWorkoutRequest body) {
        return scheduleService.update(id, body);
    }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable Long id) {
        scheduleService.delete(id);
    }
}
