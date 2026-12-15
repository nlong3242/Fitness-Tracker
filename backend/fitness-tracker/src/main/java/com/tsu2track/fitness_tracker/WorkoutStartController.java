package com.tsu2track.fitness_tracker;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import jakarta.validation.Valid;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.dto.LastVideosRequest;
import com.tsu2track.fitness_tracker.dto.Limits;
import com.tsu2track.fitness_tracker.service.ExerciseService;
import com.tsu2track.fitness_tracker.service.LastTimeService;

/* Everything the live workout page needs to open, in one request (the app
   asked for it a round trip at a time: the exercises, then last time's sets
   for each, then where the ones never done here were last done):
   - workoutExercises: the workout's own list.
   - exercises: today's list. With ids (exercises added, replaced or removed
     during the workout), those, in order; an unknown id (or another
     account's) is left out, a deleted exercise still shows. Without, the
     workout's own.
   - lastSets: per exercise of today's list, its sets the last time it was
     done in this workout (before beforeSessionId, when resuming).
   - lastDone: for one never done in this workout, the last time it was
     done in any (null if never).
   - sessionSets: resuming (beforeSessionId), the sets already logged.
   Each is what the endpoint the app used before answers.

   And last time's videos for the same page (iPhone app), asked for after
   it opens: POST /workouts/{id}/last-videos (LastTimeService.findLastVideos). */
@RestController
public class WorkoutStartController {

    private final ExerciseService exerciseService;
    private final LastTimeService lastTimeService;

    public WorkoutStartController(ExerciseService exerciseService, LastTimeService lastTimeService) {
        this.exerciseService = exerciseService;
        this.lastTimeService = lastTimeService;
    }

    public record StartData(List<Exercise> workoutExercises, List<Exercise> exercises,
                            Map<Long, List<ExerciseSet>> lastSets, Map<Long, LastTimeService.LastDone> lastDone,
                            List<ExerciseSet> sessionSets) {}

    @GetMapping("/workouts/{workoutId}/start-data")
    public StartData startData(@PathVariable Long workoutId,
                               @RequestParam(required = false) List<Long> ids,
                               @RequestParam(required = false) Long beforeSessionId) {
        if (ids != null && ids.size() > Limits.MAX_IDS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At most " + Limits.MAX_IDS + " exercises");
        }
        List<Exercise> own = exerciseService.findByWorkout(workoutId);
        List<Exercise> today = own;
        if (ids != null) {
            Map<Long, Exercise> byId = new LinkedHashMap<>();
            for (Exercise e : own) byId.put(e.getId(), e);
            today = new ArrayList<>();
            Set<Long> taken = new HashSet<>();
            for (Long id : ids) {
                Exercise e = byId.get(id);
                // Added today: an unknown id is left out; a deleted one still shows.
                if (e == null) e = exerciseService.findUsable(id).orElse(null);
                if (e != null && taken.add(e.getId())) today.add(e);
            }
        }
        Map<Long, List<ExerciseSet>> lastSets = new LinkedHashMap<>();
        Map<Long, LastTimeService.LastDone> lastDone = new LinkedHashMap<>();
        for (Exercise e : today) {
            List<ExerciseSet> sets = lastTimeService.findLastSets(workoutId, e.getId(), beforeSessionId);
            lastSets.put(e.getId(), sets);
            if (sets.isEmpty()) lastDone.put(e.getId(), lastTimeService.findLastDone(e.getId(), beforeSessionId).orElse(null));
        }
        List<ExerciseSet> sessionSets = beforeSessionId != null ? lastTimeService.findSetsBySession(beforeSessionId) : List.of();
        return new StartData(own, today, lastSets, lastDone, sessionSets);
    }

    public record LastVideos(Map<Long, List<LastTimeService.LastVideo>> videos) {}

    @PostMapping("/workouts/{workoutId}/last-videos")
    public LastVideos lastVideos(@PathVariable Long workoutId, @RequestBody @Valid LastVideosRequest body) {
        return new LastVideos(lastTimeService.findLastVideos(workoutId, body.exerciseIds(), body.setIds(), body.beforeSessionId()));
    }
}
