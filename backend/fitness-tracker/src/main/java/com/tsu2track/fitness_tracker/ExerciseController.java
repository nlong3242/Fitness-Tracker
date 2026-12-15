package com.tsu2track.fitness_tracker;


import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.List;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.WebRequest;

import com.tsu2track.fitness_tracker.dto.CreateExerciseRequest;
import com.tsu2track.fitness_tracker.dto.Limits;
import com.tsu2track.fitness_tracker.dto.UpdateExerciseRequest;
import com.tsu2track.fitness_tracker.service.ExerciseService;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;

@RestController
public class ExerciseController {
    private final ExerciseService exerciseService;

    public ExerciseController(ExerciseService exerciseService) {
        this.exerciseService = exerciseService;
    }

    // ----- Library endpoints -----

    /* The whole library (about 300 rows). It carries an ETag made from its
       contents, and a request whose If-None-Match still matches gets an empty
       304: the app keeps the list on the device and only downloads it again
       when something in it changed (an edit here or on another device, or a
       new built-in). */
    @GetMapping("/exercises")
    public List<ExerciseService.ListItem> getAllExercises(WebRequest request) {
        List<ExerciseService.ListItem> all = exerciseService.findAll();
        if (request.checkNotModified(etagOf(all))) return null;
        return all;
    }

    /* Records print every field, with enums by name, so equal lists give the
       same tag across restarts. Weak (W/), as Tomcat won't gzip an answer
       with a strong tag, and the list is 65 KB unzipped. */
    static String etagOf(List<ExerciseService.ListItem> items) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(items.toString().getBytes(StandardCharsets.UTF_8));
            return "W/\"" + Base64.getUrlEncoder().withoutPadding().encodeToString(hash) + "\"";
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    @GetMapping("/exercises/{id}")
    public Exercise getExercise(@PathVariable Long id) {
        return exerciseService.findById(id);
    }

    // A Custom copy of a built-in exercise that takes over from it (see ExerciseService).
    @PostMapping("/exercises/{id}/copy")
    public Exercise copyBuiltInExercise(@PathVariable Long id) {
        return exerciseService.copyBuiltIn(id);
    }

    @PostMapping("/exercises")
    public Exercise createLibraryExercise(@RequestBody @Valid CreateExerciseRequest req) {
        return exerciseService.create(req);
    }

    @PutMapping("/exercises/{id}")
    public Exercise updateLibraryExercise(@PathVariable Long id, @RequestBody @Valid UpdateExerciseRequest body) {
        return exerciseService.update(id, body);
    }

    @DeleteMapping("/exercises/{id}")
    public void deleteLibraryExercise(@PathVariable Long id) {
        exerciseService.softDelete(id);
    }

    // ----- Workout-scoped endpoints -----

    @GetMapping("/workouts/{workoutId}/exercises")
    public List<Exercise> getWorkoutExercises(@PathVariable Long workoutId) {
        return exerciseService.findByWorkout(workoutId);
    }

    /* Deprecated: today's app makes the exercise, then links it (/link).
       Kept for installed app builds that still call it (each build carries its own
       front end); remove only once none is in use. */
    @Deprecated
    @PostMapping("/workouts/{workoutId}/exercises")
    public Exercise createAndLinkExercise(@RequestBody @Valid CreateExerciseRequest req, @PathVariable Long workoutId) {
        return exerciseService.createAndLinkToWorkout(workoutId, req);
    }

    @PostMapping("/workouts/{workoutId}/exercises/{exerciseId}/link")
    public Exercise linkExerciseToWorkout(@PathVariable Long workoutId, @PathVariable Long exerciseId) {
        return exerciseService.linkToWorkout(workoutId, exerciseId);
    }

    @PutMapping("/workouts/{workoutId}/exercises/{id}")
    public Exercise updateExerciseFromWorkout(@PathVariable Long workoutId, @PathVariable Long id, @RequestBody @Valid UpdateExerciseRequest body) {
        return exerciseService.update(id, body);
    }

    @DeleteMapping("/workouts/{workoutId}/exercises/{id}")
    public void unlinkExerciseFromWorkout(@PathVariable Long workoutId, @PathVariable Long id) {
        exerciseService.unlinkFromWorkout(workoutId, id);
    }

    @PutMapping("/workouts/{workoutId}/exercises/{id}/replace/{replacementId}")
    public void replaceExerciseInWorkout(@PathVariable Long workoutId, @PathVariable Long id, @PathVariable Long replacementId) {
        exerciseService.replaceInWorkout(workoutId, id, replacementId);
    }

    public static class OrderBody {
        @Size(max = Limits.MAX_IDS)
        private List<Long> orderedExerciseIds;
        public List<Long> getOrderedExerciseIds() { return orderedExerciseIds; }
        public void setOrderedExerciseIds(List<Long> orderedExerciseIds) { this.orderedExerciseIds = orderedExerciseIds; }
    }

    @PatchMapping("/workouts/{workoutId}/exercises/order")
    public void reorderWorkoutExercises(@PathVariable Long workoutId, @Valid @RequestBody OrderBody body) {
        exerciseService.reorder(workoutId, body.getOrderedExerciseIds());
    }

    // ----- Notes -----

    // Up to 5000 characters, what the notes columns hold (3-05).
    public static class NoteBody {
        @Size(max = 5000, message = "A note can be at most 5000 characters.")
        private String content;
        public String getContent() { return content; }
        public void setContent(String content) { this.content = content; }
    }

    @PutMapping("/exercises/{id}/note")
    public Exercise updateNote(@PathVariable Long id, @Valid @RequestBody NoteBody body) {
        return exerciseService.updateNote(id, body.getContent());
    }
}
