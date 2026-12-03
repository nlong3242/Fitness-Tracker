package com.tsu2track.fitness_tracker;

import java.time.LocalDate;
import java.util.List;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.format.annotation.DateTimeFormat.ISO;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.WebRequest;

import com.tsu2track.fitness_tracker.dto.ProfileRequest;
import com.tsu2track.fitness_tracker.dto.RestSecondsRequest;
import com.tsu2track.fitness_tracker.dto.RestTimerRequest;
import com.tsu2track.fitness_tracker.dto.SideRestRequest;
import com.tsu2track.fitness_tracker.dto.StepGoalRequest;
import com.tsu2track.fitness_tracker.dto.WorkoutTimerRequest;
import com.tsu2track.fitness_tracker.service.ProfilePhotoService;
import com.tsu2track.fitness_tracker.service.ProfileService;
import com.tsu2track.fitness_tracker.validation.DateWindow;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/profile")
public class ProfileController {
    private final ProfileService profileService;
    private final ProfilePhotoService photos;
    private final DateWindow dateWindow;

    public ProfileController(ProfileService profileService, ProfilePhotoService photos, DateWindow dateWindow) {
        this.profileService = profileService;
        this.photos = photos;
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

    /* The profile photo (Settings): a 256 × 256 JPEG, 404 when there's
       none. Its ETag is its version, so the app's check (If-None-Match)
       gets an empty 304 until the photo changes. Never cached anywhere
       without that check, and only for this account. */
    @GetMapping("/photo")
    public ResponseEntity<byte[]> photo(WebRequest request) {
        var photo = photos.mine();
        if (photo.isEmpty()) return ResponseEntity.notFound().build();
        if (request.checkNotModified(etag(photo.get().version()))) return null;
        return ResponseEntity.ok()
            .contentType(MediaType.IMAGE_JPEG)
            .cacheControl(CacheControl.noCache().cachePrivate())
            .body(photo.get().jpeg());
    }

    /* A new photo: the image itself as the body (JPEG or PNG, under the
       64 KB body limit). The server keeps its own re-encoded copy
       (ProfilePhotoService); 400 when it isn't a usable photo (or is over
       2048 pixels a side), 429 when others are being decoded and none
       finishes within a second. Answers 204 with the new ETag. */
    @PutMapping(value = "/photo", consumes = { MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE })
    public ResponseEntity<Void> savePhoto(@RequestBody byte[] image) {
        long version = photos.save(image);
        return ResponseEntity.noContent().eTag(etag(version)).build();
    }

    @DeleteMapping("/photo")
    public ResponseEntity<Void> deletePhoto() {
        photos.delete();
        return ResponseEntity.noContent().build();
    }

    private static String etag(long version) {
        return "\"" + version + "\"";
    }

    /* The one-side rest (Settings): on or off and/or its length. 400 when
       the body has neither. */
    @PutMapping("/side-rest")
    public UserProfile saveSideRest(@Valid @RequestBody SideRestRequest body) {
        if (body.on() == null && body.seconds() == null) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, "on", "Choose on or off, or a rest time.");
        }
        return profileService.saveSideRest(body.on(), body.seconds());
    }

    // Start a rest after each set or not (Settings); on by default.
    @PutMapping("/rest-timer")
    public UserProfile saveRestTimerOn(@Valid @RequestBody RestTimerRequest body) {
        return profileService.saveRestTimerOn(body.on());
    }
}
