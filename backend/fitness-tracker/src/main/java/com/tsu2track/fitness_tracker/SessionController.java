package com.tsu2track.fitness_tracker;

import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Page;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.tsu2track.fitness_tracker.dto.CreateSessionBody;
import com.tsu2track.fitness_tracker.dto.ExerciseListBody;
import com.tsu2track.fitness_tracker.dto.FinishBody;
import com.tsu2track.fitness_tracker.dto.Limits;
import com.tsu2track.fitness_tracker.service.SessionFinishService;
import com.tsu2track.fitness_tracker.service.SessionHistoryService;
import com.tsu2track.fitness_tracker.service.LastTimeService;
import com.tsu2track.fitness_tracker.service.SessionService;

import jakarta.validation.Valid;

@RestController
public class SessionController {
    private static final int MAX_PAGE_SIZE = 100;

    private final SessionService sessionService;
    private final SessionFinishService sessionFinishService;
    private final SessionHistoryService sessionHistoryService;
    private final LastTimeService lastTimeService;

    public SessionController(SessionService sessionService, SessionFinishService sessionFinishService,
                             SessionHistoryService sessionHistoryService, LastTimeService lastTimeService) {
        this.sessionService = sessionService;
        this.sessionFinishService = sessionFinishService;
        this.sessionHistoryService = sessionHistoryService;
        this.lastTimeService = lastTimeService;
    }

    @GetMapping("/workouts/{workoutId}/sessions")
    public Page<SessionService.PastSession> getSessions(
        @PathVariable Long workoutId,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "5") int size
    ) {
        // Clamp instead of rejecting: PageRequest.of throws on a negative page
        // or a size below 1, and an uncapped size returns the whole history.
        int safePage = Math.clamp(page, 0, Limits.MAX_PAGE);
        int safeSize = Math.clamp(size, 1, MAX_PAGE_SIZE);
        return sessionService.findSessions(workoutId, PageRequest.of(safePage, safeSize));
    }

    // What Reset workout would delete (finished sessions, their sets), for its question.
    @GetMapping("/workouts/{workoutId}/history/count")
    public SessionHistoryService.HistoryCount countWorkoutHistory(@PathVariable Long workoutId) {
        return sessionHistoryService.countWorkoutHistory(workoutId);
    }

    // Reset workout: deletes its finished sessions (SessionHistoryService.resetWorkoutHistory);
    // answers what went.
    @DeleteMapping("/workouts/{workoutId}/history")
    public SessionHistoryService.HistoryCount resetWorkoutHistory(@PathVariable Long workoutId) {
        return sessionHistoryService.resetWorkoutHistory(workoutId);
    }

    // 204 when there's nothing to resume.
    @GetMapping("/sessions/unfinished")
    public ResponseEntity<Session> getUnfinishedSession() {
        return sessionService.findUnfinishedSession()
            .map(ResponseEntity::ok)
            .orElseGet(() -> ResponseEntity.noContent().build());
    }

    /* Only one workout in progress per account: with one already open
       (e.g. started on another device), 409 with that session, so the app
       can offer to discard it or go to it instead. Two starts at the same
       moment both pass the first check; the database lets only one in
       (V26) and the other gets the same 409. 404 for a workout that isn't
       the account's. */
    @PostMapping("/workouts/{workoutId}/sessions")
    public ResponseEntity<Session> createSession(@PathVariable Long workoutId,
                                                 @RequestBody(required = false) CreateSessionBody body) {
        Optional<Session> open = sessionService.findUnfinishedSession();
        if (open.isPresent()) return ResponseEntity.status(HttpStatus.CONFLICT).body(open.get());
        try {
            // No body (deprecated): today's app always sends one with the date.
            // Kept for installed app builds that still call it (each build carries its own
            // front end); remove only once none is in use.
            Session created = body == null ? sessionService.createSession(workoutId, null)
                : sessionService.createSession(workoutId, body.getStartedAt(), body.getScheduledWorkoutId(), body.getDate());
            return ResponseEntity.ok(created);
        } catch (DataIntegrityViolationException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(openAfterRace().orElseThrow(() -> e));
        }
    }

    // The session that won a start race. It's committed before the loser's
    // insert fails on Postgres; H2 can refuse while the winner is still
    // committing, so look again briefly: up to half a second.
    private static final int RACE_LOOKS = 20;
    private static final long RACE_LOOK_GAP_MS = 25;

    private Optional<Session> openAfterRace() {
        for (int attempt = 0; attempt < RACE_LOOKS; attempt++) {
            Optional<Session> open = sessionService.findUnfinishedSession();
            if (open.isPresent()) return open;
            try {
                Thread.sleep(RACE_LOOK_GAP_MS);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        return Optional.empty();
    }

    @PostMapping("/sessions/{sessionId}/finish")
    public Session finishSession(@PathVariable Long sessionId, @RequestBody(required = false) @Valid FinishBody body) {
        // No body, or syncCalendar false (deprecated): today's app always sends
        // syncCalendar true; older builds ticked the calendar themselves.
        // Kept for installed app builds that still call it (each build carries its own
        // front end); remove only once none is in use.
        if (body == null) return sessionFinishService.finishSession(sessionId, null, null);
        SessionFinishService.FinishCalendar calendar = body.isSyncCalendar()
            ? new SessionFinishService.FinishCalendar(body.getScheduledWorkoutId()) : null;
        if (body.getExerciseIds() != null) {
            return sessionFinishService.finishWithExercises(sessionId, body.getExerciseIds(),
                body.isUpdateWorkout(), body.getFinishedAt(), calendar);
        }
        return sessionFinishService.finishSession(sessionId, body.getOrderedExerciseIds(), body.getFinishedAt(), calendar);
    }

    /* The workout's exercises become exactly these, in order: "Update the
       workout from now on" at the end of a live workout with nothing
       logged (nothing to finish: its session goes, discard-if-empty). */
    @PutMapping("/workouts/{workoutId}/exercise-list")
    public ResponseEntity<Void> setWorkoutExerciseList(@PathVariable Long workoutId, @RequestBody @Valid ExerciseListBody body) {
        sessionFinishService.setWorkoutList(workoutId, body.getExerciseIds());
        return ResponseEntity.noContent().build();
    }

    // 404 for another account's session, as for a missing one.
    @GetMapping("/sessions/{sessionId}")
    public Session getSession(@PathVariable Long sessionId) {
        return sessionHistoryService.findSession(sessionId);
    }

    @GetMapping("/sessions/{sessionId}/exercises")
    public List<SessionExercise> getSessionExercises(@PathVariable Long sessionId) {
        return sessionHistoryService.findSessionExercises(sessionId);
    }

    /* Editing a finished workout's exercises, that day only (the workout's
       own list stays). 409 for a workout still in progress. Each answers the
       session's exercises as they now are. */
    @PostMapping("/sessions/{sessionId}/exercises")
    public List<SessionExercise> addSessionExercises(@PathVariable Long sessionId, @RequestBody @Valid ExerciseListBody body) {
        return sessionHistoryService.addSessionExercises(sessionId, body.getExerciseIds());
    }

    // Its sets in that workout go too; 409 for the last one.
    @DeleteMapping("/sessions/{sessionId}/exercises/{exerciseId}")
    public List<SessionExercise> removeSessionExercise(@PathVariable Long sessionId, @PathVariable Long exerciseId) {
        return sessionHistoryService.removeSessionExercise(sessionId, exerciseId);
    }

    // Takes its place in the order; its sets in that workout go.
    @PutMapping("/sessions/{sessionId}/exercises/{exerciseId}/replace/{replacementId}")
    public List<SessionExercise> replaceSessionExercise(@PathVariable Long sessionId, @PathVariable Long exerciseId,
                                                        @PathVariable Long replacementId) {
        return sessionHistoryService.replaceSessionExercise(sessionId, exerciseId, replacementId);
    }

    public record Removed(boolean removed) {}

    /* Two "remove it if it has no sets" calls, one for each kind of
       workout. Both answer { removed }; each refuses the other kind with a
       409, and that refusal is the point, so don't merge them or loosen it:
       - remove-if-empty: a FINISHED workout (history). Its page tidies up
         after its sets were deleted. The 409 for one in progress keeps the
         live workout, often empty since Start makes it, safe from that
         tidy-up.
       - discard-if-empty: the workout IN PROGRESS. Finish and auto-end use
         it with nothing logged. The 409 for a finished one keeps history
         safe from a phone that still holds the id of a workout finished on
         another device. It also applies type changes waiting on the workout. */

    // Leaving a past workout's editing page: one left with no sets goes.
    @PostMapping("/sessions/{sessionId}/remove-if-empty")
    public Removed removeIfEmpty(@PathVariable Long sessionId) {
        return new Removed(sessionHistoryService.removeIfEmpty(sessionId));
    }

    // Finish or auto-end of the workout in progress with nothing logged:
    // removed rather than saved to history. { removed: false } if it has sets.
    @PostMapping("/sessions/{sessionId}/discard-if-empty")
    public Removed discardIfEmpty(@PathVariable Long sessionId) {
        return new Removed(sessionHistoryService.discardIfEmpty(sessionId));
    }

    @DeleteMapping("/sessions/{sessionId}")
    public void deleteSession(@PathVariable Long sessionId) {
        sessionHistoryService.deleteSession(sessionId);
    }

    @GetMapping("/workouts/{workoutId}/sessions/{sessionId}/previous-totals")
    public ResponseEntity<LastTimeService.SessionTotals> getPreviousTotals(
        @PathVariable Long workoutId,
        @PathVariable Long sessionId
    ) {
        Optional<LastTimeService.SessionTotals> totals = lastTimeService.findPreviousTotals(workoutId, sessionId);
        return totals.map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.notFound().build());
    }
}
