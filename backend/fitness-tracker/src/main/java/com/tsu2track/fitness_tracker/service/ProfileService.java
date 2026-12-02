package com.tsu2track.fitness_tracker.service;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Objects;
import java.util.Optional;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.tsu2track.fitness_tracker.ApiFieldException;
import com.tsu2track.fitness_tracker.StepGoalChange;
import com.tsu2track.fitness_tracker.StepGoalChangeRepository;
import com.tsu2track.fitness_tracker.UserProfile;
import com.tsu2track.fitness_tracker.UserProfileRepository;
import com.tsu2track.fitness_tracker.dto.ProfileRequest;
import com.tsu2track.fitness_tracker.dto.StepGoalRequest;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* The logged-in account's profile. None until it's first saved: the app
   shows the set-up page until then. Saving replaces every field, so a
   field left blank is cleared. A new weekly goal is also recorded for
   the week it's set in (WeeklyGoals), so past weeks keep theirs. */
@Service
public class ProfileService {
    static final int MAX_AGE_YEARS = 120;
    // The privacy policy's minimum age (frontend/privacy.html "Age").
    static final int MIN_AGE_YEARS = 16;
    static final int STEP_GOAL_INCREMENT = 500;

    private final UserProfileRepository profileRepository;
    private final WeeklyGoals weeklyGoals;
    private final StepGoalChangeRepository stepGoalChanges;
    private final Clock clock;

    public ProfileService(UserProfileRepository profileRepository, WeeklyGoals weeklyGoals,
                          StepGoalChangeRepository stepGoalChanges, Clock clock) {
        this.profileRepository = profileRepository;
        this.weeklyGoals = weeklyGoals;
        this.stepGoalChanges = stepGoalChanges;
        this.clock = clock;
    }

    public Optional<UserProfile> mine() {
        return profileRepository.findById(CurrentUser.id());
    }

    // weekStart: the Monday of the user's current week (their calendar, as
    // the home page sends it); the server's own week if not given.
    @Transactional
    public UserProfile save(ProfileRequest req, LocalDate weekStart) {
        LocalDate today = LocalDate.now(clock);
        if (req.birthDate() != null && req.birthDate().isBefore(today.minusYears(MAX_AGE_YEARS))) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, "birthDate", "Date of birth is too far in the past.");
        }
        // A day's slack: the phone's today can be a day ahead of the
        // server's (New Zealand against UTC), and it checks with its own.
        if (req.birthDate() != null && req.birthDate().isAfter(today.plusDays(1).minusYears(MIN_AGE_YEARS))) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, "birthDate", "You must be 16 or older to use Tsu2Track.");
        }
        Long userId = CurrentUser.id();
        UserProfile profile = profileRepository.findById(userId).orElseGet(() -> new UserProfile(userId));
        if (!Objects.equals(profile.getWeeklyGoal(), req.weeklyGoal())) {
            weeklyGoals.record(weekStart != null ? weekStart : today.with(DayOfWeek.MONDAY), req.weeklyGoal());
        }
        profile.setName(req.name().trim());
        profile.setBirthDate(req.birthDate());
        profile.setHeightCm(req.heightCm());
        profile.setWeeklyGoal(req.weeklyGoal());
        profile.setUpdatedAt(LocalDateTime.now(clock));
        return profileRepository.save(profile);
    }

    // The rest timer's length, from Settings. Needs a profile first (the
    // app asks for one before anything else).
    @Transactional
    public UserProfile saveRestSeconds(int seconds) {
        UserProfile profile = existing();
        profile.setRestSeconds(seconds);
        profile.setUpdatedAt(LocalDateTime.now(clock));
        return profileRepository.save(profile);
    }

    // Show the live workout's stopwatch or not, from Settings.
    @Transactional
    public UserProfile saveShowWorkoutTimer(boolean show) {
        UserProfile profile = existing();
        profile.setShowWorkoutTimer(show);
        profile.setUpdatedAt(LocalDateTime.now(clock));
        return profileRepository.save(profile);
    }

    /* The daily step goal, from the Steps page, counting from `from` (the
       app's today, already kept within a day of the server's). Past days
       keep theirs: the change is recorded for its day, a second change
       that day replaces it, and any dated later go. Needs a profile first,
       as the other settings do. */
    @Transactional
    public UserProfile saveStepGoal(int steps, LocalDate from) {
        if (steps % STEP_GOAL_INCREMENT != 0) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, "steps", StepGoalRequest.MESSAGE);
        }
        UserProfile profile = existing();
        Long userId = profile.getUserId();
        stepGoalChanges.deleteLaterThan(userId, from);
        StepGoalChange change = stepGoalChanges.findByUserIdAndFromDate(userId, from)
            .orElseGet(() -> new StepGoalChange(from, steps));
        change.setSteps(steps);
        stepGoalChanges.save(change);
        profile.setStepGoal(steps);
        profile.setUpdatedAt(LocalDateTime.now(clock));
        return profileRepository.save(profile);
    }

    // The step goal's changes, oldest first; none = 10,000 throughout.
    public List<StepGoalChange> stepGoals() {
        return stepGoalChanges.findByUserIdOrderByFromDateAsc(CurrentUser.id());
    }

    public UserProfile saveRestTimerOn(boolean on) {
        UserProfile profile = existing();
        profile.setRestTimerOn(on);
        profile.setUpdatedAt(LocalDateTime.now(clock));
        return profileRepository.save(profile);
    }

    // The one-side rest's switch and/or length, from Settings.
    @Transactional
    public UserProfile saveSideRest(Boolean on, Integer seconds) {
        UserProfile profile = existing();
        if (on != null) profile.setSideRestOn(on);
        if (seconds != null) profile.setSideRestSeconds(seconds);
        profile.setUpdatedAt(LocalDateTime.now(clock));
        return profileRepository.save(profile);
    }

    // Settings need a profile first (the app asks for one before anything).
    private UserProfile existing() {
        return profileRepository.findById(CurrentUser.id())
            .orElseThrow(() -> new ApiFieldException(HttpStatus.NOT_FOUND, "profile", "Set up your profile first."));
    }
}
