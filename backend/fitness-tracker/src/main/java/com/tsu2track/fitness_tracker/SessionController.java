package com.tsu2track.fitness_tracker;

import java.time.Instant;
import java.time.LocalDate;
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

import com.tsu2track.fitness_tracker.service.ExerciseHistoryService;
import com.tsu2track.fitness_tracker.service.HomeOverviewService;
import com.tsu2track.fitness_tracker.service.SessionFinishService;
import com.tsu2track.fitness_tracker.service.SessionHistoryService;
import com.tsu2track.fitness_tracker.service.LastTimeService;
import com.tsu2track.fitness_tracker.service.SessionService;
import com.tsu2track.fitness_tracker.validation.DateWindow;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;

@RestController
public class SessionController {
    private static final int MAX_PAGE_SIZE = 100;
    // Most exercise ids one list may carry (a workout's, a finish's): far
    // more than any real workout, few enough to load in one query.
    public static final int MAX_IDS = 200;

    private final SessionService sessionService;
    private final SessionFinishService sessionFinishService;
    private final SessionHistoryService sessionHistoryService;
    private final HomeOverviewService homeOverviewService;
    private final LastTimeService lastTimeService;
    private final ExerciseHistoryService exerciseHistoryService;
    private final DateWindow dateWindow;

    public SessionController(SessionService sessionService, SessionFinishService sessionFinishService,
                             SessionHistoryService sessionHistoryService, HomeOverviewService homeOverviewService,
                             LastTimeService lastTimeService, ExerciseHistoryService exerciseHistoryService,
                             DateWindow dateWindow) {
        this.sessionService = sessionService;
        this.sessionFinishService = sessionFinishService;
        this.sessionHistoryService = sessionHistoryService;
        this.homeOverviewService = homeOverviewService;
        this.lastTimeService = lastTimeService;
        this.exerciseHistoryService = exerciseHistoryService;
        this.dateWindow = dateWindow;
    }

    // A row on Past sessions. bestVolume: the workout's most volume (finished).
    public record PastSession(Long id, LocalDate date, boolean finished, Long durationSeconds,
                              long sets, double volume, boolean bestVolume) {}

    @GetMapping("/workouts/{workoutId}/sessions")
    public Page<PastSession> getSessions(
        @PathVariable Long workoutId,
        @RequestParam(defaultValue = "0") int page,
        @RequestParam(defaultValue = "5") int size
    ) {
        // Clamp instead of rejecting: PageRequest.of throws on a negative page
        // or a size below 1, and an uncapped size returns the whole history.
        int safePage = Math.clamp(page, 0, ExerciseHistoryController.MAX_PAGE);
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

    /* Home page stats. lastSession / nextPlanned are null when there's none;
       plannedThatDay counts nextPlanned's day's plans still to do, itself
       included (0 with no nextPlanned). weekDays: the week strip, Monday
       (weekStart) to Sunday. lastSessionSets: sets logged in lastSession (0
       with none); its length is lastSession.durationSeconds. nextLastDone:
       when nextPlanned's workout was last finished (null if never, or no
       nextPlanned). latestPr: the newest ★ (ExerciseHistoryService.latestPr),
       null with none. */
    public record HomeOverview(long sessionsThisWeek, Session lastSession,
                               int weekStreak, ScheduledWorkout nextPlanned,
                               long plannedThatDay, List<HomeOverviewService.WeekDay> weekDays,
                               long lastSessionSets, LocalDate nextLastDone,
                               ExerciseHistoryService.LatestPr latestPr) {}

    // The dates Home sends (weekStart, today) must fall in DateWindow (1900
    // to ten years ahead); others are 400 rather than a search of
    // centuries. Home's own wording, which installed apps may show.
    static final String DATE_MESSAGE =
        "must be from " + DateWindow.EARLIEST + " to " + DateWindow.YEARS_AHEAD + " years from today";

    private void checkDate(String field, LocalDate date) {
        dateWindow.check(field, date, DATE_MESSAGE);
    }

    // today defaults to the server's date for pages cached before it was sent.
    @GetMapping("/sessions/overview")
    public HomeOverview getOverview(@RequestParam LocalDate weekStart,
                                    @RequestParam(required = false) LocalDate today) {
        checkDate("weekStart", weekStart);
        checkDate("today", today);
        ScheduledWorkout next = homeOverviewService.findNextPlanned(today != null ? today : dateWindow.today()).orElse(null);
        Session last = homeOverviewService.findLastFinishedSession().orElse(null);
        return new HomeOverview(
            homeOverviewService.countFinishedInWeek(weekStart),
            last,
            homeOverviewService.countWeekStreak(weekStart),
            next,
            next != null ? homeOverviewService.countPlannedOn(next.getDate()) : 0,
            homeOverviewService.weekDays(weekStart),
            last != null ? homeOverviewService.countSets(last) : 0,
            next != null ? homeOverviewService.lastDone(next.getWorkoutId()).orElse(null) : null,
            exerciseHistoryService.latestPr());
    }

    // One week's days for Home's week strip, Monday (weekStart) to Sunday,
    // when stepping to another week (the overview has this week's).
    @GetMapping("/sessions/week")
    public List<HomeOverviewService.WeekDay> getWeek(@RequestParam LocalDate weekStart) {
        checkDate("weekStart", weekStart);
        return homeOverviewService.weekDays(weekStart);
    }

    // startedAt (optional): when Start was tapped, for the workout stopwatch.
    // scheduledWorkoutId (optional): the calendar plan it was started from.
    // date (optional): the phone's date, used within a day of the server's
    // (SessionService.MAX_DATE_SKEW_DAYS).
    public static class CreateSessionBody {
        private Instant startedAt;
        private Long scheduledWorkoutId;
        private LocalDate date;
        public Instant getStartedAt() { return startedAt; }
        public void setStartedAt(Instant startedAt) { this.startedAt = startedAt; }
        public Long getScheduledWorkoutId() { return scheduledWorkoutId; }
        public void setScheduledWorkoutId(Long scheduledWorkoutId) { this.scheduledWorkoutId = scheduledWorkoutId; }
        public LocalDate getDate() { return date; }
        public void setDate(LocalDate date) { this.date = date; }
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

    /* finishedAt (optional): when the workout ended, if not now (auto-end).
       exerciseIds (optional): exactly the exercises done today, in order,
       when they differ from the workout's (added, replaced or removed during
       the workout); it wins over orderedExerciseIds. updateWorkout: also
       make the workout's own list match exerciseIds, from now on. */
    public static class FinishBody {
        @Size(max = MAX_IDS)
        private List<Long> orderedExerciseIds;
        @Size(max = MAX_IDS)
        private List<Long> exerciseIds;
        private boolean updateWorkout;
        private Instant finishedAt;
        // Tick it off on the calendar too (SessionFinishService.completeOnCalendar):
        // the app sends this; scheduledWorkoutId is the plan it was started from.
        private boolean syncCalendar;
        private Long scheduledWorkoutId;
        public boolean isSyncCalendar() { return syncCalendar; }
        public void setSyncCalendar(boolean syncCalendar) { this.syncCalendar = syncCalendar; }
        public Long getScheduledWorkoutId() { return scheduledWorkoutId; }
        public void setScheduledWorkoutId(Long scheduledWorkoutId) { this.scheduledWorkoutId = scheduledWorkoutId; }
        public List<Long> getOrderedExerciseIds() { return orderedExerciseIds; }
        public void setOrderedExerciseIds(List<Long> orderedExerciseIds) { this.orderedExerciseIds = orderedExerciseIds; }
        public List<Long> getExerciseIds() { return exerciseIds; }
        public void setExerciseIds(List<Long> exerciseIds) { this.exerciseIds = exerciseIds; }
        public boolean isUpdateWorkout() { return updateWorkout; }
        public void setUpdateWorkout(boolean updateWorkout) { this.updateWorkout = updateWorkout; }
        public Instant getFinishedAt() { return finishedAt; }
        public void setFinishedAt(Instant finishedAt) { this.finishedAt = finishedAt; }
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

    public static class ExerciseListBody {
        @Size(max = MAX_IDS)
        private List<Long> exerciseIds;
        public List<Long> getExerciseIds() { return exerciseIds; }
        public void setExerciseIds(List<Long> exerciseIds) { this.exerciseIds = exerciseIds; }
    }

    /* The workout's exercises become exactly these, in order: "Update the
       workout from now on" at the end of a live workout with nothing
       logged (no session to finish). */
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

    // Leaving a past workout's editing page: one left with no sets goes.
    @PostMapping("/sessions/{sessionId}/remove-if-empty")
    public Removed removeIfEmpty(@PathVariable Long sessionId) {
        return new Removed(sessionHistoryService.removeIfEmpty(sessionId));
    }

    @DeleteMapping("/sessions/{sessionId}")
    public void deleteSession(@PathVariable Long sessionId) {
        sessionHistoryService.deleteSession(sessionId);
    }

    public static class SessionTotals {
        private int exercises;
        private int sets;
        private int reps;
        private double volume;
        private int durationSeconds;   // Time and Distance & time sets
        private double distanceKm;
        private LocalDate date;        // the session these are from ("Compared with Mon 23 Nov")

        public LocalDate getDate() { return date; }
        public void setDate(LocalDate date) { this.date = date; }
        public int getExercises() { return exercises; }
        public int getSets() { return sets; }
        public int getReps() { return reps; }
        public double getVolume() { return volume; }
        public int getDurationSeconds() { return durationSeconds; }
        public double getDistanceKm() { return distanceKm; }

        public void setExercises(int exercises) { this.exercises = exercises; }
        public void setSets(int sets) { this.sets = sets; }
        public void setReps(int reps) { this.reps = reps; }
        public void setVolume(double volume) { this.volume = volume; }
        public void setDurationSeconds(int durationSeconds) { this.durationSeconds = durationSeconds; }
        public void setDistanceKm(double distanceKm) { this.distanceKm = distanceKm; }
    }

    @GetMapping("/workouts/{workoutId}/sessions/{sessionId}/previous-totals")
    public ResponseEntity<SessionTotals> getPreviousTotals(
        @PathVariable Long workoutId,
        @PathVariable Long sessionId
    ) {
        Optional<SessionTotals> totals = lastTimeService.findPreviousTotals(workoutId, sessionId);
        return totals.map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.notFound().build());
    }
}
