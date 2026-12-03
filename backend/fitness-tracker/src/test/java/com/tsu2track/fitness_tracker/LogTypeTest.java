package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.context.annotation.Import;

import com.tsu2track.fitness_tracker.security.AuthConfig;
import com.tsu2track.fitness_tracker.dto.CreateExerciseRequest;
import com.tsu2track.fitness_tracker.dto.CreateSetRequest;
import com.tsu2track.fitness_tracker.dto.UpdateExerciseRequest;
import com.tsu2track.fitness_tracker.dto.UpdateSetRequest;
import com.tsu2track.fitness_tracker.service.CalendarPlans;
import com.tsu2track.fitness_tracker.service.ExerciseHistoryService;
import com.tsu2track.fitness_tracker.service.ExerciseHistoryService.History;
import com.tsu2track.fitness_tracker.service.ExerciseHistoryService.HistorySession;
import com.tsu2track.fitness_tracker.service.ExerciseHistoryService.HistorySet;
import com.tsu2track.fitness_tracker.service.ExerciseHistoryService.TrendPoint;
import com.tsu2track.fitness_tracker.service.ExerciseNotes;
import com.tsu2track.fitness_tracker.service.ExerciseService;
import com.tsu2track.fitness_tracker.service.HiddenExercises;
import com.tsu2track.fitness_tracker.service.SessionLookups;
import com.tsu2track.fitness_tracker.service.SessionCleanup;
import com.tsu2track.fitness_tracker.service.SetService;
import com.tsu2track.fitness_tracker.service.SessionFinishService;
import com.tsu2track.fitness_tracker.service.SessionHistoryService;
import com.tsu2track.fitness_tracker.service.HomeOverviewService;
import com.tsu2track.fitness_tracker.service.LastTimeService;
import com.tsu2track.fitness_tracker.service.SessionService;
import com.tsu2track.fitness_tracker.service.WeeklyGoals;

/* Exercises that aren't weight × reps (LogType): which numbers a set
   takes, Cardio, a type change waiting for the workout being done, and
   "last time" and records starting fresh after a change. */
@DataJpaTest
@ExtendWith(LoggedIn.class)
@Import({ SessionService.class, SessionLookups.class, SessionCleanup.class, SetService.class, SessionFinishService.class,
          SessionHistoryService.class, HomeOverviewService.class, LastTimeService.class, ExerciseService.class, ExerciseHistoryService.class,
          ExerciseNotes.class, HiddenExercises.class, WeeklyGoals.class, CalendarPlans.class, AuthConfig.class })
class LogTypeTest {

    @Autowired TestEntityManager em;
    @Autowired SessionService sessions;
    @Autowired LastTimeService lastTimeService;
    @Autowired SessionFinishService sessionFinishService;
    @Autowired SessionHistoryService sessionHistoryService;
    @Autowired SetService setService;
    @Autowired ExerciseService exercises;
    @Autowired ExerciseHistoryService history;
    @Autowired SessionExerciseRepository sessionExercises;

    private Workout workout;

    @BeforeEach
    void setUp() {
        workout = em.persist(new Workout("Core"));
    }

    // --- the numbers a set takes ---

    @Test
    void missingRepsAreReported() {
        Exercise bench = inWorkout(exercise("Bench Press", ExerciseCategory.CHEST, null));
        Session s = sessions.createSession(workout.getId());

        assertThatThrownBy(() -> setService.createSet(s.getId(), bench.getId(), new CreateSetRequest(20.0, null, null, null, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("reps"));
    }

    @Test
    void aTimeSetTakesATimeAndNothingElse() {
        Exercise plank = inWorkout(exercise("Plank", ExerciseCategory.CORE, LogType.TIME));
        Session s = sessions.createSession(workout.getId());

        ExerciseSet set = setService.createSet(s.getId(), plank.getId(), new CreateSetRequest(null, null, 90, null, null, null));

        assertThat(set.getLogType()).isEqualTo(LogType.TIME);
        assertThat(set).extracting(ExerciseSet::getDurationSeconds, ExerciseSet::getWeight, ExerciseSet::getReps)
            .containsExactly(90, 0.0, 0);
        assertThatThrownBy(() -> setService.createSet(s.getId(), plank.getId(), new CreateSetRequest(null, 10, 90, null, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("reps"));
        assertThatThrownBy(() -> setService.createSet(s.getId(), plank.getId(), new CreateSetRequest(null, null, null, null, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("durationSeconds"));
        assertThatThrownBy(() -> setService.updateSet(set.getId(), new UpdateSetRequest(null, null, 60, 1.0, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("distanceKm"));
    }

    @Test
    void aRepsSetTakesNoWeight() {
        Exercise pushUp = inWorkout(exercise("Push-up", ExerciseCategory.CHEST, LogType.REPS));
        Session s = sessions.createSession(workout.getId());

        assertThat(setService.createSet(s.getId(), pushUp.getId(), new CreateSetRequest(null, 15, null, null, null, null)).getReps())
            .isEqualTo(15);
        assertThatThrownBy(() -> setService.createSet(s.getId(), pushUp.getId(), new CreateSetRequest(0.0, 15, null, null, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("weight"));
    }

    // RIR: on rep sets (Weight & reps, Reps) only, optional there.
    @Test
    void rirOnlyOnRepSets() {
        Exercise bench = inWorkout(exercise("Bench Press", ExerciseCategory.CHEST, null));
        Exercise pushUp = inWorkout(exercise("Push-up", ExerciseCategory.CHEST, LogType.REPS));
        Exercise plank = inWorkout(exercise("Plank", ExerciseCategory.CORE, LogType.TIME));
        Session s = sessions.createSession(workout.getId());

        assertThat(setService.createSet(s.getId(), bench.getId(), new CreateSetRequest(80.0, 5, null, null, 2, null)).getRir())
            .isEqualTo(2);
        assertThat(setService.createSet(s.getId(), pushUp.getId(), new CreateSetRequest(null, 15, null, null, 0, null)).getRir())
            .isEqualTo(0);
        assertThat(setService.createSet(s.getId(), bench.getId(), new CreateSetRequest(80.0, 5, null, null, null, null)).getRir())
            .isNull();
        assertThatThrownBy(() -> setService.createSet(s.getId(), plank.getId(), new CreateSetRequest(null, null, 60, null, 1, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("rir"));
        ExerciseSet held = setService.createSet(s.getId(), plank.getId(), new CreateSetRequest(null, null, 60, null, null, null));
        assertThatThrownBy(() -> setService.updateSet(held.getId(), new UpdateSetRequest(null, null, 60, null, 1)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("rir"));
    }

    @Test
    void distanceIsOptionalButTimeIsNot() {
        Exercise rope = inWorkout(exercise("Rope Jumping", ExerciseCategory.CARDIO, null));
        Session s = sessions.createSession(workout.getId());

        assertThat(setService.createSet(s.getId(), rope.getId(), new CreateSetRequest(null, null, 600, null, null, null)).getDistanceKm())
            .isNull();
        assertThat(setService.createSet(s.getId(), rope.getId(), new CreateSetRequest(null, null, 1725, 5.2, null, null)).getDistanceKm())
            .isEqualTo(5.2);
        assertThatThrownBy(() -> setService.createSet(s.getId(), rope.getId(), new CreateSetRequest(null, null, null, 5.2, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("durationSeconds"));
    }

    @Test
    void aCarryTakesWeightAndDistanceAndMaybeATime() {
        Exercise carry = inWorkout(exercise("Farmer's Carry", ExerciseCategory.OTHER, LogType.WEIGHT_DISTANCE));
        Session s = sessions.createSession(workout.getId());

        ExerciseSet untimed = setService.createSet(s.getId(), carry.getId(), new CreateSetRequest(40.0, null, null, 0.04, null, null));
        assertThat(untimed).extracting(ExerciseSet::getWeight, ExerciseSet::getDistanceKm, ExerciseSet::getDurationSeconds,
                ExerciseSet::getReps)
            .containsExactly(40.0, 0.04, null, 0);
        assertThat(setService.createSet(s.getId(), carry.getId(), new CreateSetRequest(100.0, null, 45, 0.05, null, null))
            .getDurationSeconds()).isEqualTo(45);
        assertThatThrownBy(() -> setService.createSet(s.getId(), carry.getId(), new CreateSetRequest(40.0, null, 45, null, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("distanceKm"));
        assertThatThrownBy(() -> setService.createSet(s.getId(), carry.getId(), new CreateSetRequest(null, null, null, 0.04, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("weight"));
        assertThatThrownBy(() -> setService.createSet(s.getId(), carry.getId(), new CreateSetRequest(40.0, 10, null, 0.04, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("reps"));
    }

    @Test
    void aHoldTakesATimeAndMaybeAWeight() {
        Exercise hold = inWorkout(exercise("Weighted Plank", ExerciseCategory.CORE, LogType.WEIGHT_TIME));
        Session s = sessions.createSession(workout.getId());

        assertThat(setService.createSet(s.getId(), hold.getId(), new CreateSetRequest(20.0, null, 45, null, null, null)))
            .extracting(ExerciseSet::getWeight, ExerciseSet::getDurationSeconds, ExerciseSet::getDistanceKm, ExerciseSet::getReps)
            .containsExactly(20.0, 45, null, 0);
        assertThat(setService.createSet(s.getId(), hold.getId(), new CreateSetRequest(null, null, 60, null, null, null)).getWeight())
            .isEqualTo(0.0);
        assertThatThrownBy(() -> setService.createSet(s.getId(), hold.getId(), new CreateSetRequest(20.0, null, null, null, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("durationSeconds"));
        assertThatThrownBy(() -> setService.createSet(s.getId(), hold.getId(), new CreateSetRequest(20.0, null, 45, 0.04, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("distanceKm"));
        assertThatThrownBy(() -> setService.createSet(s.getId(), hold.getId(), new CreateSetRequest(20.0, 10, 45, null, null, null)))
            .isInstanceOfSatisfying(ApiFieldException.class, e -> assertThat(e.getField()).isEqualTo("reps"));
    }

    // --- choosing the type ---

    @Test
    void weightAndRepsUnlessSaidOtherwise() {
        assertThat(exercise("Bench Press", ExerciseCategory.CHEST, null).getLogType()).isEqualTo(LogType.WEIGHT_REPS);
        assertThat(exercise("Plank", ExerciseCategory.CORE, LogType.TIME).getLogType()).isEqualTo(LogType.TIME);
    }

    @Test
    void cardioIsAlwaysDistanceAndTime() {
        Exercise run = exercise("Treadmill Run", ExerciseCategory.CARDIO, LogType.REPS);
        assertThat(run.getLogType()).isEqualTo(LogType.DISTANCE_TIME);

        Exercise sled = exercise("Sled Push", ExerciseCategory.OTHER, LogType.WEIGHT_REPS);
        update(sled, ExerciseCategory.CARDIO, null);
        assertThat(sled.getLogType()).isEqualTo(LogType.DISTANCE_TIME);
    }

    @Test
    void leavingTheTypeOutKeepsIt() {
        Exercise plank = exercise("Plank", ExerciseCategory.CORE, LogType.TIME);

        update(plank, ExerciseCategory.CORE, null);

        assertThat(plank.getLogType()).isEqualTo(LogType.TIME);
    }

    // --- changing the type ---

    @Test
    void withNoWorkoutGoingTheChangeIsImmediate() {
        Exercise plank = inWorkout(exercise("Plank", ExerciseCategory.CORE, LogType.REPS));

        update(plank, ExerciseCategory.CORE, LogType.TIME);

        assertThat(plank.getLogType()).isEqualTo(LogType.TIME);
        assertThat(plank.getPendingLogType()).isNull();
    }

    @Test
    void duringAWorkoutTheChangeWaitsUntilItsFinished() {
        Exercise plank = inWorkout(exercise("Plank", ExerciseCategory.CORE, LogType.REPS));
        Session s = sessions.createSession(workout.getId());

        update(plank, ExerciseCategory.CORE, LogType.TIME);

        assertThat(plank.getLogType()).isEqualTo(LogType.REPS);
        assertThat(plank.getPendingLogType()).isEqualTo(LogType.TIME);
        // The workout being done still logs it as reps.
        assertThat(setService.createSet(s.getId(), plank.getId(), new CreateSetRequest(null, 20, null, null, null, null)).getLogType())
            .isEqualTo(LogType.REPS);

        sessionFinishService.finishSession(s.getId(), null);

        assertThat(plank.getLogType()).isEqualTo(LogType.TIME);
        assertThat(plank.getPendingLogType()).isNull();
        assertThat(sessionExercises.findBySession_IdOrderByPositionAsc(s.getId()))
            .extracting(SessionExercise::getLogType).containsExactly(LogType.REPS);
    }

    @Test
    void discardingTheWorkoutAlsoApplies() {
        Exercise plank = inWorkout(exercise("Plank", ExerciseCategory.CORE, LogType.REPS));
        Session s = sessions.createSession(workout.getId());
        update(plank, ExerciseCategory.CORE, LogType.TIME);

        sessionHistoryService.deleteSession(s.getId());

        assertThat(plank.getLogType()).isEqualTo(LogType.TIME);
        assertThat(plank.getPendingLogType()).isNull();
    }

    @Test
    void changingBackDuringTheWorkoutCancelsIt() {
        Exercise plank = inWorkout(exercise("Plank", ExerciseCategory.CORE, LogType.REPS));
        Session s = sessions.createSession(workout.getId());
        update(plank, ExerciseCategory.CORE, LogType.TIME);

        update(plank, ExerciseCategory.CORE, LogType.REPS);
        sessionFinishService.finishSession(s.getId(), null);

        assertThat(plank.getLogType()).isEqualTo(LogType.REPS);
        assertThat(plank.getPendingLogType()).isNull();
    }

    @Test
    void anExerciseNotInTheWorkoutBeingDoneChangesAtOnce() {
        sessions.createSession(workout.getId());
        Exercise wallSit = exercise("Wall Sit", ExerciseCategory.LEGS, LogType.REPS);

        update(wallSit, ExerciseCategory.LEGS, LogType.TIME);

        assertThat(wallSit.getLogType()).isEqualTo(LogType.TIME);
    }

    @Test
    void lastTimeAndRecordsStartFreshAfterAChange() {
        Exercise plank = inWorkout(exercise("Plank", ExerciseCategory.CORE, LogType.REPS));
        Session reps = finishedSession(plank, new CreateSetRequest(null, 20, null, null, null, null));
        update(plank, ExerciseCategory.CORE, LogType.TIME);

        // Nothing logged as a time yet: no "last time", no records.
        assertThat(lastTimeService.findLastSets(workout.getId(), plank.getId(), null)).isEmpty();
        assertThat(history.history(plank.getId(), 0, 10).records().bestSet()).isNull();

        Session time = finishedSession(plank, new CreateSetRequest(null, null, 90, null, null, null));

        assertThat(lastTimeService.findLastSets(workout.getId(), plank.getId(), null))
            .extracting(ExerciseSet::getDurationSeconds).containsExactly(90);
        History h = history.history(plank.getId(), 0, 10);
        assertThat(h.records().logType()).isEqualTo(LogType.TIME);
        assertThat(h.records().bestSet().durationSeconds()).isEqualTo(90);
        // Both sessions are listed, each with its own type; only the new one has a ★.
        assertThat(h.sessions()).extracting(HistorySession::sessionId, HistorySession::logType)
            .containsExactly(org.assertj.core.groups.Tuple.tuple(time.getId(), LogType.TIME),
                             org.assertj.core.groups.Tuple.tuple(reps.getId(), LogType.REPS));
        assertThat(h.sessions().get(1).sets()).extracting(HistorySet::pr).containsExactly(false);

        // Changing back brings the old ones back.
        update(plank, ExerciseCategory.CORE, LogType.REPS);
        assertThat(lastTimeService.findLastSets(workout.getId(), plank.getId(), null))
            .extracting(ExerciseSet::getReps).containsExactly(20);
        assertThat(history.history(plank.getId(), 0, 10).records().bestSet().reps()).isEqualTo(20);
    }

    // --- records by type ---

    @Test
    void repsAndTimeRecordsAreTheMostAndTheLongest() {
        Exercise pushUp = inWorkout(exercise("Push-up", ExerciseCategory.CHEST, LogType.REPS));
        finishedSession(pushUp, new CreateSetRequest(null, 20, null, null, null, null),
                                new CreateSetRequest(null, 25, null, null, null, null),
                                new CreateSetRequest(null, 15, null, null, null, null));
        assertThat(history.history(pushUp.getId(), 0, 10).records())
            .satisfies(r -> assertThat(r.bestSet().reps()).isEqualTo(25))
            .satisfies(r -> assertThat(r.heaviest()).isNull());

        Exercise plank = inWorkout(exercise("Plank", ExerciseCategory.CORE, LogType.TIME));
        finishedSession(plank, new CreateSetRequest(null, null, 60, null, null, null),
                               new CreateSetRequest(null, null, 105, null, null, null));
        assertThat(history.history(plank.getId(), 0, 10).records().bestSet().durationSeconds()).isEqualTo(105);
    }

    @Test
    void distanceRecordsAreTheLongestDistanceAndTheFastestPace() {
        Exercise run = inWorkout(exercise("Treadmill Run", ExerciseCategory.CARDIO, null));
        finishedSession(run, new CreateSetRequest(null, null, 1800, 5.0, null, null),    // 6:00 / km
                             new CreateSetRequest(null, null, 1100, 2.0, null, null),    // 9:10 / km
                             new CreateSetRequest(null, null, 1000, 3.0, null, null));   // 5:33 / km

        History h = history.history(run.getId(), 0, 10);

        assertThat(h.records().bestSet().distanceKm()).isEqualTo(5.0);
        assertThat(h.records().fastestPace().distanceKm()).isEqualTo(3.0);
        assertThat(h.sessions().get(0).sets()).extracting(HistorySet::pr).containsExactly(true, false, false);
    }

    @Test
    void withoutADistanceTheLongestTimeIsBest() {
        Exercise rope = inWorkout(exercise("Rope Jumping", ExerciseCategory.CARDIO, null));
        finishedSession(rope, new CreateSetRequest(null, null, 300, null, null, null),
                              new CreateSetRequest(null, null, 600, null, null, null));

        History h = history.history(rope.getId(), 0, 10);

        assertThat(h.records().bestSet().durationSeconds()).isEqualTo(600);
        assertThat(h.records().fastestPace()).isNull();
    }

    @Test
    void aCarryRecordIsTheMostWeightThenTheLongestThenTheQuickest() {
        Exercise sled = inWorkout(exercise("Sled Push", ExerciseCategory.OTHER, LogType.WEIGHT_DISTANCE));
        finishedSession(sled, new CreateSetRequest(80.0, null, null, 0.1, null, null),     // longest, lighter
                              new CreateSetRequest(100.0, null, 40, 0.05, null, null),
                              new CreateSetRequest(100.0, null, 30, 0.05, null, null),     // heaviest, quicker
                              new CreateSetRequest(100.0, null, null, 0.04, null, null));

        History h = history.history(sled.getId(), 0, 10);

        assertThat(h.records().bestSet()).extracting(r -> r.weight(), r -> r.distanceKm(), r -> r.durationSeconds())
            .containsExactly(100.0, 0.05, 30);
        assertThat(h.records().heaviest()).isNull();
        assertThat(h.sessions().get(0).sets()).extracting(HistorySet::pr).containsExactly(false, false, true, false);
        assertThat(h.trend())
            .satisfies(t -> assertThat(t.metric()).isEqualTo("KG"))
            .satisfies(t -> assertThat(t.points()).extracting(TrendPoint::value).containsExactly(100.0));
    }

    @Test
    void aHoldRecordIsTheHeaviestThenTheLongestAndBodyweightCounts() {
        Exercise hold = inWorkout(exercise("Weighted Plank", ExerciseCategory.CORE, LogType.WEIGHT_TIME));
        finishedSession(hold, new CreateSetRequest(null, null, 120, null, null, null),   // longest, bodyweight
                              new CreateSetRequest(20.0, null, 40, null, null, null),
                              new CreateSetRequest(20.0, null, 50, null, null, null),    // heaviest, longer
                              new CreateSetRequest(10.0, null, 90, null, null, null));

        History h = history.history(hold.getId(), 0, 10);

        assertThat(h.records().bestSet()).extracting(r -> r.weight(), r -> r.durationSeconds())
            .containsExactly(20.0, 50);
        assertThat(h.sessions().get(0).sets()).extracting(HistorySet::pr).containsExactly(false, false, true, false);
        assertThat(h.trend())
            .satisfies(t -> assertThat(t.metric()).isEqualTo("KG"))
            .satisfies(t -> assertThat(t.points()).extracting(TrendPoint::value).containsExactly(20.0));

        Exercise bodyweight = inWorkout(exercise("Wall Sit Hold", ExerciseCategory.LEGS, LogType.WEIGHT_TIME));
        finishedSession(bodyweight, new CreateSetRequest(null, null, 60, null, null, null),
                                    new CreateSetRequest(null, null, 75, null, null, null));
        History b = history.history(bodyweight.getId(), 0, 10);
        assertThat(b.records().bestSet()).extracting(r -> r.weight(), r -> r.durationSeconds()).containsExactly(0.0, 75);
        assertThat(b.trend())
            .satisfies(t -> assertThat(t.metric()).isEqualTo("SECONDS"))
            .satisfies(t -> assertThat(t.points()).extracting(TrendPoint::value).containsExactly(75.0));
    }

    // --- the History chart's trend by type ---

    @Test
    void repsAndTimeTrendsAreTheMostAndTheLongest() {
        Exercise pushUp = inWorkout(exercise("Push-up", ExerciseCategory.CHEST, LogType.REPS));
        finishedSession(pushUp, new CreateSetRequest(null, 20, null, null, null, null),
                                new CreateSetRequest(null, 25, null, null, null, null));
        assertThat(history.history(pushUp.getId(), 0, 10).trend())
            .satisfies(t -> assertThat(t.metric()).isEqualTo("REPS"))
            .satisfies(t -> assertThat(t.points()).extracting(TrendPoint::value).containsExactly(25.0));

        Exercise plank = inWorkout(exercise("Plank", ExerciseCategory.CORE, LogType.TIME));
        finishedSession(plank, new CreateSetRequest(null, null, 60, null, null, null),
                               new CreateSetRequest(null, null, 105, null, null, null));
        assertThat(history.history(plank.getId(), 0, 10).trend())
            .satisfies(t -> assertThat(t.metric()).isEqualTo("SECONDS"))
            .satisfies(t -> assertThat(t.points()).extracting(TrendPoint::value).containsExactly(105.0));
    }

    @Test
    void aDistanceTrendLeavesOutSessionsWithNoDistance() {
        Exercise run = inWorkout(exercise("Treadmill Run", ExerciseCategory.CARDIO, null));
        finishedSession(run, new CreateSetRequest(null, null, 1800, 5.0, null, null),
                             new CreateSetRequest(null, null, 900, 2.5, null, null));
        finishedSession(run, new CreateSetRequest(null, null, 720, null, null, null));   // no distance: no point

        assertThat(history.history(run.getId(), 0, 10).trend())
            .satisfies(t -> assertThat(t.metric()).isEqualTo("KM"))
            .satisfies(t -> assertThat(t.points()).extracting(TrendPoint::value).containsExactly(5.0));
    }

    @Test
    void withNoDistancesTheTrendIsTime() {
        Exercise rope = inWorkout(exercise("Rope Jumping", ExerciseCategory.CARDIO, null));
        finishedSession(rope, new CreateSetRequest(null, null, 300, null, null, null));
        finishedSession(rope, new CreateSetRequest(null, null, 600, null, null, null));

        // Both sessions are today: one point, the longer.
        assertThat(history.history(rope.getId(), 0, 10).trend())
            .satisfies(t -> assertThat(t.metric()).isEqualTo("SECONDS"))
            .satisfies(t -> assertThat(t.points()).extracting(TrendPoint::value).containsExactly(600.0));
    }

    @Test
    void theTrendStartsFreshAfterATypeChange() {
        Exercise plank = inWorkout(exercise("Plank", ExerciseCategory.CORE, LogType.REPS));
        finishedSession(plank, new CreateSetRequest(null, 20, null, null, null, null));
        update(plank, ExerciseCategory.CORE, LogType.TIME);
        assertThat(history.history(plank.getId(), 0, 10).trend().points()).isEmpty();

        finishedSession(plank, new CreateSetRequest(null, null, 90, null, null, null));
        assertThat(history.history(plank.getId(), 0, 10).trend().points())
            .extracting(TrendPoint::value).containsExactly(90.0);
    }

    // --- helpers ---

    private Exercise exercise(String name, ExerciseCategory category, LogType type) {
        return exercises.create(new CreateExerciseRequest(name, category, null, null, null, null, null, null, false, type));
    }

    private Exercise inWorkout(Exercise exercise) {
        em.persist(new WorkoutExercise(workout, exercise, 0));
        return exercise;
    }

    private void update(Exercise exercise, ExerciseCategory category, LogType type) {
        exercises.update(exercise.getId(),
            new UpdateExerciseRequest(exercise.getName(), category, null, null, null, null, null, false, type));
    }

    private Session finishedSession(Exercise exercise, CreateSetRequest... sets) {
        Session s = sessions.createSession(workout.getId());
        for (CreateSetRequest set : List.of(sets)) setService.createSet(s.getId(), exercise.getId(), set);
        return sessionFinishService.finishSession(s.getId(), null);
    }
}
