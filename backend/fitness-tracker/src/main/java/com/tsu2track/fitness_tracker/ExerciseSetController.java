package com.tsu2track.fitness_tracker;

import java.util.List;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.tsu2track.fitness_tracker.dto.CreateSetRequest;
import com.tsu2track.fitness_tracker.dto.SetIdsRequest;
import com.tsu2track.fitness_tracker.dto.UpdateSetRequest;
import com.tsu2track.fitness_tracker.service.LastTimeService;
import com.tsu2track.fitness_tracker.service.SessionHistoryService;
import com.tsu2track.fitness_tracker.service.SetService;

import jakarta.validation.Valid;

@RestController
public class ExerciseSetController {
    private final SetService setService;
    private final SessionHistoryService sessionHistoryService;
    private final LastTimeService lastTimeService;

    public ExerciseSetController(SetService setService, SessionHistoryService sessionHistoryService,
                                 LastTimeService lastTimeService) {
        this.setService = setService;
        this.sessionHistoryService = sessionHistoryService;
        this.lastTimeService = lastTimeService;
    }

    @GetMapping("/sessions/{sessionId}/sets")
    public List<ExerciseSet> getSets(@PathVariable Long sessionId) {
        return lastTimeService.findSetsBySession(sessionId);
    }

    @GetMapping("/workouts/{workoutId}/exercises/{exerciseId}/last-sets")
    public List<ExerciseSet> getLastSets(
        @PathVariable Long workoutId,
        @PathVariable Long exerciseId,
        @RequestParam(required = false) Long beforeSessionId
    ) {
        return lastTimeService.findLastSets(workoutId, exerciseId, beforeSessionId);
    }

    // The last time the exercise was done in any workout (sets, date, the
    // workout's name); 204 if never.
    @GetMapping("/exercises/{exerciseId}/last-done")
    public ResponseEntity<LastTimeService.LastDone> getLastDone(
        @PathVariable Long exerciseId,
        @RequestParam(required = false) Long beforeSessionId
    ) {
        return lastTimeService.findLastDone(exerciseId, beforeSessionId)
            .map(ResponseEntity::ok)
            .orElseGet(() -> ResponseEntity.noContent().build());
    }

    // What Reset exercise would delete (sets, sessions they're in), for its question.
    @GetMapping("/exercises/{exerciseId}/history/count")
    public SessionHistoryService.HistoryCount countHistory(@PathVariable Long exerciseId) {
        return sessionHistoryService.countExerciseHistory(exerciseId);
    }

    // Reset exercise: deletes the account's finished history of it
    // (SessionHistoryService.resetExerciseHistory); answers what went.
    // keepSessionId: the finished workout being edited keeps the exercise.
    @DeleteMapping("/exercises/{exerciseId}/history")
    public SessionHistoryService.HistoryCount resetHistory(@PathVariable Long exerciseId,
                                                    @RequestParam(required = false) Long keepSessionId) {
        return sessionHistoryService.resetExerciseHistory(exerciseId, keepSessionId);
    }

    @PostMapping("/sessions/{sessionId}/sets")
    public ExerciseSet createSet(@RequestBody @Valid CreateSetRequest body, @RequestParam Long exerciseId, @PathVariable Long sessionId) {
        return setService.createSet(sessionId, exerciseId, body);
    }

    @PutMapping("/sets/{setId}")
    public ExerciseSet updateSet(@PathVariable Long setId, @RequestBody @Valid UpdateSetRequest body) {
        return setService.updateSet(setId, body);
    }

    @DeleteMapping("/sets/{setId}")
    public void deleteSet(@PathVariable Long setId) {
        setService.deleteSet(setId);
    }

    public record SetIds(List<Long> ids) {}

    /* Which of these set ids still exist in this account, ascending (up to
       SetIdsRequest.MAX_IDS a call). For the app's set videos, kept on the
       phone by set id: a video whose set isn't listed is deleted there. */
    @PostMapping("/sets/existing")
    public SetIds existingSets(@RequestBody @Valid SetIdsRequest body) {
        return new SetIds(setService.existingSetIds(body.ids()));
    }
}
