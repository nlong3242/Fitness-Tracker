package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.LocalDate;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.security.AuthConfig;
import com.tsu2track.fitness_tracker.service.CalendarPlans;
import com.tsu2track.fitness_tracker.service.ExerciseNotes;
import com.tsu2track.fitness_tracker.service.SessionLookups;
import com.tsu2track.fitness_tracker.service.SessionCleanup;
import com.tsu2track.fitness_tracker.service.SetService;
import com.tsu2track.fitness_tracker.service.SessionFinishService;
import com.tsu2track.fitness_tracker.service.SessionHistoryService;
import com.tsu2track.fitness_tracker.service.HomeOverviewService;
import com.tsu2track.fitness_tracker.service.LastTimeService;
import com.tsu2track.fitness_tracker.service.SessionService;
import com.tsu2track.fitness_tracker.service.WeeklyGoals;

/* finishSession writes the permanent history snapshot (SessionExercise rows):
   which exercises the session shows, in what order, under what name. */
@DataJpaTest
@ExtendWith(LoggedIn.class)
@Import({ SessionService.class, SessionLookups.class, SessionCleanup.class, SetService.class, SessionFinishService.class,
          SessionHistoryService.class, HomeOverviewService.class, LastTimeService.class, ExerciseNotes.class, WeeklyGoals.class, CalendarPlans.class, AuthConfig.class })
class SessionServiceFinishTest {

    @Autowired TestEntityManager em;
    @Autowired SessionService sessionService;
    @Autowired SessionExerciseRepository sessionExerciseRepository;
    @Autowired WorkoutExerciseRepository workoutExerciseRepository;

    private Workout workout;
    private Exercise bench;
    private Exercise row;
    private Exercise curl;
    private Session session;

    @BeforeEach
    void setUp() {
        workout = em.persist(new Workout("Upper"));
        bench = exercise("Bench Press", ExerciseCategory.CHEST);
        row = exercise("Row", ExerciseCategory.BACK);
        curl = exercise("Curl", ExerciseCategory.ARMS);
        // Workout order: bench, row, curl.
        em.persist(new WorkoutExercise(workout, bench, 0));
        em.persist(new WorkoutExercise(workout, row, 1));
        em.persist(new WorkoutExercise(workout, curl, 2));
        session = new Session();
        session.setWorkout(workout);
        session.setDate(LocalDate.of(2026, 1, 5));
        session = em.persist(session);
    }

    @Test
    void withoutAnOrderUsesTheWorkoutsOrder() {
        finish(null);

        assertThat(snapshotNames()).containsExactly("Bench Press", "Row", "Curl");
    }

    @Test
    void usesTheOrderTheUserArrangedThenAppendsTheRest() {
        finish(List.of(curl.getId(), bench.getId()));

        assertThat(snapshotNames()).containsExactly("Curl", "Bench Press", "Row");
    }

    @Test
    void ignoresIdsThatAreNotInTheWorkout() {
        finish(List.of(999_999L, row.getId()));

        assertThat(snapshotNames()).containsExactly("Row", "Bench Press", "Curl");
    }

    @Test
    void keepsAnExerciseThatHasSetsButWasRemovedFromTheWorkout() {
        Exercise dips = exercise("Dips", ExerciseCategory.CHEST);
        set(dips, 0, 10); // logged this session, but never part of the workout

        finish(null);

        assertThat(snapshotNames()).containsExactly("Bench Press", "Row", "Curl", "Dips");
    }

    @Test
    void snapshotKeepsTheNameFromFinishTime() {
        finish(null);
        Exercise renamed = em.find(Exercise.class, bench.getId());
        renamed.setName("Flat Bench");
        em.flush();
        em.clear();

        assertThat(snapshotNames()).first().isEqualTo("Bench Press");
    }

    @Test
    void positionsAreSequentialFromZero() {
        finish(null);

        assertThat(snapshots()).extracting(SessionExercise::getPosition).containsExactly(0, 1, 2);
    }

    @Test
    void marksTheSessionFinished() {
        Session result = finish(null);

        assertThat(result.isFinished()).isTrue();
        assertThat(em.find(Session.class, session.getId()).isFinished()).isTrue();
    }

    @Test
    void finishingTwiceDoesNotDuplicateTheSnapshot() {
        finish(null);
        finish(List.of(curl.getId()));

        assertThat(snapshotNames()).containsExactly("Bench Press", "Row", "Curl");
    }

    // --- exerciseIds: exactly what was done today (added/replaced/removed) ---

    @Test
    void exactListRecordsOnlyTodaysExercises() {
        Exercise dips = exercise("Dips", ExerciseCategory.CHEST);
        // Bench swapped for Dips, Row removed.
        finishExact(List.of(dips.getId(), curl.getId()), false);

        assertThat(snapshotNames()).containsExactly("Dips", "Curl");
    }

    @Test
    void todayOnlyLeavesTheWorkoutAsItWas() {
        Exercise dips = exercise("Dips", ExerciseCategory.CHEST);
        finishExact(List.of(dips.getId(), curl.getId()), false);

        assertThat(workoutNames()).containsExactly("Bench Press", "Row", "Curl");
    }

    @Test
    void updateWorkoutMakesTheWorkoutMatchToday() {
        Exercise dips = exercise("Dips", ExerciseCategory.CHEST);
        finishExact(List.of(curl.getId(), dips.getId()), true);

        assertThat(workoutNames()).containsExactly("Curl", "Dips");
        assertThat(snapshotNames()).containsExactly("Curl", "Dips");
    }

    @Test
    void updateWorkoutKeepsTheLinksThatStay() {
        Long curlLinkId = linkId(curl);
        finishExact(List.of(curl.getId(), bench.getId()), true);

        assertThat(linkId(curl)).isEqualTo(curlLinkId);
        assertThat(workoutNames()).containsExactly("Curl", "Bench Press");
    }

    @Test
    void exactListSkipsUnknownAndRepeatedIds() {
        finishExact(List.of(999_999L, row.getId(), row.getId()), true);

        assertThat(snapshotNames()).containsExactly("Row");
        assertThat(workoutNames()).containsExactly("Row");
    }

    @Test
    void exactListStillKeepsAnExerciseWithSetsLoggedToday() {
        set(bench, 60, 5);
        finishExact(List.of(row.getId()), false);

        assertThat(snapshotNames()).containsExactly("Row", "Bench Press");
    }

    @Test
    void finishingTwiceWithAnExactListChangesNothing() {
        finishExact(List.of(row.getId()), false);
        finishExact(List.of(curl.getId()), true);

        assertThat(snapshotNames()).containsExactly("Row");
        assertThat(workoutNames()).containsExactly("Bench Press", "Row", "Curl");
    }

    @Test
    void unknownSessionIsNotFound() {
        assertThatThrownBy(() -> sessionService.finishSession(999_999L, null))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    // --- helpers ---

    private Session finish(List<Long> orderedExerciseIds) {
        em.flush();
        em.clear();
        Session result = sessionService.finishSession(session.getId(), orderedExerciseIds);
        em.flush();
        em.clear();
        return result;
    }

    private Session finishExact(List<Long> exerciseIds, boolean updateWorkout) {
        em.flush();
        em.clear();
        Session result = sessionService.finishWithExercises(session.getId(), exerciseIds, updateWorkout, null);
        em.flush();
        em.clear();
        return result;
    }

    private List<String> workoutNames() {
        return workoutExerciseRepository.findLiveByWorkoutId(workout.getId()).stream()
            .map(we -> we.getExercise().getName()).toList();
    }

    private Long linkId(Exercise exercise) {
        return workoutExerciseRepository.findByWorkout_IdAndExercise_Id(workout.getId(), exercise.getId())
            .orElseThrow().getId();
    }

    private List<SessionExercise> snapshots() {
        return sessionExerciseRepository.findBySession_IdOrderByPositionAsc(session.getId());
    }

    private List<String> snapshotNames() {
        return snapshots().stream().map(SessionExercise::getName).toList();
    }

    private Exercise exercise(String name, ExerciseCategory category) {
        Exercise e = new Exercise(name);
        e.setCategory(category);
        return em.persist(e);
    }

    private void set(Exercise exercise, double weight, int reps) {
        ExerciseSet s = new ExerciseSet();
        s.setSession(em.find(Session.class, session.getId()));
        s.setExercise(exercise);
        s.setWeight(weight);
        s.setReps(reps);
        em.persist(s);
    }
}
