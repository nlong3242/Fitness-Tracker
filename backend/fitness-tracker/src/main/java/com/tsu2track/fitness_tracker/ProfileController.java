package com.tsu2track.fitness_tracker;

import java.time.LocalDate;
import java.util.List;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.format.annotation.DateTimeFormat.ISO;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.tsu2track.fitness_tracker.dto.ProfileRequest;
import com.tsu2track.fitness_tracker.dto.RestSecondsRequest;
import com.tsu2track.fitness_tracker.dto.RestTimerRequest;
import com.tsu2track.fitness_tracker.dto.StepGoalRequest;
import com.tsu2track.fitness_tracker.dto.WorkoutTimerRequest;
import com.tsu2track.fitness_tracker.service.ProfileService;
import com.tsu2track.fitness_tracker.validation.DateWindow;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/profile")
public class ProfileController {
    private final ProfileService profileService;
    private final DateWindow dateWindow;

    public ProfileController(ProfileService profileService, DateWindow dateWindow) {
        this.profileService = profileService;
        this.dateWindow = dateWindow;
    }

    // 204 until the profile is first saved (the app then asks for it).
    @GetMapping
    public ResponseEntity<UserProfile> mine() {
        return profileService.mine()
            .map(ResponseEntity::ok)
            .orElseGet(() -> ResponseEntity.noContent().build());
    }

    // PUT: one profile per account, saved whole each time. weekStart (the
    // Monday of the user's week) dates a weekly goal change; it's kept to the
    // server's week give or take a day, so a change can't be backdated.
    @PutMapping
    public UserProfile save(@Valid @RequestBody ProfileRequest body,
                            @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate weekStart) {
        return profileService.save(body, dateWindow.clientWeekStart(weekStart));
    }

    // The rest timer's length (Settings), saved on its own so the profile
    // form never has to carry it.
    @PutMapping("/rest-seconds")
    public UserProfile saveRestSeconds(@Valid @RequestBody RestSecondsRequest body) {
        return profileService.saveRestSeconds(body.seconds());
    }

    // Show the live workout's stopwatch or not (Settings); on by default.
    @PutMapping("/workout-timer")
    public UserProfile saveShowWorkoutTimer(@Valid @RequestBody WorkoutTimerRequest body) {
        return profileService.saveShowWorkoutTimer(body.show());
    }

    // The daily step goal (the Steps page), counting from `from` (the app's
    // today, kept within a day of the server's, so it can't be backdated).
    @PutMapping("/step-goal")
    public UserProfile saveStepGoal(@Valid @RequestBody StepGoalRequest body) {
        return profileService.saveStepGoal(body.steps(), dateWindow.clientToday(body.from()));
    }

    // The step goal's changes, [{from, steps}] oldest first; an empty list
    // means 10,000 throughout. Each past day uses the latest at or before it.
    @GetMapping("/step-goals")
    public List<StepGoalChange> stepGoals() {
        return profileService.stepGoals();
    }

    // Start a rest after each set or not (Settings); on by default.
    @PutMapping("/rest-timer")
    public UserProfile saveRestTimerOn(@Valid @RequestBody RestTimerRequest body) {
        return profileService.saveRestTimerOn(body.on());
    }
}
