package com.tsu2track.fitness_tracker;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.service.ExerciseService;
import com.tsu2track.fitness_tracker.service.LastTimeService;
import com.tsu2track.fitness_tracker.service.SessionService;

/* Everything the live workout page needs to open, in one request (the app
   asked for it a round trip at a time: the exercises, then last time's sets
   for each, then where the ones never done here were last done):
   - workoutExercises: the workout's own list.
   - exercises: today's list. With ids (exercises added, replaced or removed
     during the workout), those, in order; one gone from the library is
     left out. Without, the workout's own.
   - lastSets: per exercise of today's list, its sets the last time it was
     done in this workout (before beforeSessionId, when resuming).
   - lastDone: for one never done in this workout, the last time it was
     done in any (null if never).
   - sessionSets: resuming (beforeSessionId), the sets already logged.
   Each is what the endpoint the app used before answers. */
@RestController
public class WorkoutStartController {

    private final ExerciseService exerciseService;
    private final SessionService sessionService;

    public WorkoutStartController(ExerciseService exerciseService, SessionService sessionService) {
        this.exerciseService = exerciseService;
        this.sessionService = sessionService;
    }

    public record StartData(List<Exercise> workoutExercises, List<Exercise> exercises,
                            Map<Long, List<ExerciseSet>> lastSets, Map<Long, LastTimeService.LastDone> lastDone,
                            List<ExerciseSet> sessionSets) {}

    @GetMapping("/workouts/{workoutId}/start-data")
    public StartData startData(@PathVariable Long workoutId,
                               @RequestParam(required = false) List<Long> ids,
                               @RequestParam(required = false) Long beforeSessionId) {
        if (ids != null && ids.size() > SessionController.MAX_IDS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "At most " + SessionController.MAX_IDS + " exercises");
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
                if (e == null) e = usableOrNull(id);
                if (e != null && taken.add(e.getId())) today.add(e);
            }
        }
        Map<Long, List<ExerciseSet>> lastSets = new LinkedHashMap<>();
        Map<Long, LastTimeService.LastDone> lastDone = new LinkedHashMap<>();
        for (Exercise e : today) {
            List<ExerciseSet> sets = sessionService.findLastSets(workoutId, e.getId(), beforeSessionId);
            lastSets.put(e.getId(), sets);
            if (sets.isEmpty()) lastDone.put(e.getId(), sessionService.findLastDone(e.getId(), beforeSessionId).orElse(null));
        }
        List<ExerciseSet> sessionSets = beforeSessionId != null ? sessionService.findSetsBySession(beforeSessionId) : List.of();
        return new StartData(own, today, lastSets, lastDone, sessionSets);
    }

    // An exercise added today: left out if it's gone from the library (404).
    private Exercise usableOrNull(Long id) {
        try {
            return exerciseService.findById(id);
        } catch (ResponseStatusException e) {
            if (e.getStatusCode().value() == 404) return null;
            throw e;
        }
    }
}
