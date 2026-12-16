package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;

import com.tsu2track.fitness_tracker.service.EmptySessionSweep;

/* The server's backstop for workouts made at Start and never used
   (EmptySessionSweep): one in progress with no sets, idle over 5 hours,
   goes, any account's; one with sets, a newer one or a finished one stays.
   A type change waiting on it takes effect; the plan it was started from
   stays planned. */
@SessionServicesTest
class SessionSweepTest {

    private static final Instant SIX_HOURS_AGO = Instant.now().minus(6, ChronoUnit.HOURS);
    private static final Instant ONE_HOUR_AGO = Instant.now().minus(1, ChronoUnit.HOURS);

    @Autowired TestEntityManager em;
    @Autowired AppUserRepository users;
    @Autowired EmptySessionSweep sweep;

    private Workout workout;
    private Exercise bench;

    @BeforeEach
    void setUp() {
        workout = em.persist(new Workout("Upper"));
        bench = new Exercise("Bench");
        bench.setCategory(ExerciseCategory.CHEST);
        bench = em.persist(bench);
        em.persist(new WorkoutExercise(workout, bench, 0));
    }

    @Test
    void anEmptyOneIdleOverFiveHoursGoes() {
        Session s = open(workout, SIX_HOURS_AGO);

        assertThat(sweep.sweep()).isEqualTo(1);

        assertThat(gone(s)).isTrue();
    }

    @Test
    void aNewerEmptyOneStays() {
        Session s = open(workout, ONE_HOUR_AGO);

        assertThat(sweep.sweep()).isZero();

        assertThat(gone(s)).isFalse();
    }

    @Test
    void oneWithSetsStays() {
        Session s = open(workout, SIX_HOURS_AGO);
        ExerciseSet set = new ExerciseSet();
        set.setSession(em.find(Session.class, s.getId()));
        set.setExercise(em.find(Exercise.class, bench.getId()));
        set.setWeight(60);
        set.setReps(8);
        em.persist(set);
        em.flush();

        assertThat(sweep.sweep()).isZero();

        assertThat(gone(s)).isFalse();
    }

    @Test
    void aFinishedEmptyOneStays() {
        Session s = open(workout, SIX_HOURS_AGO);
        Session found = em.find(Session.class, s.getId());
        found.setFinished(true);
        em.flush();

        assertThat(sweep.sweep()).isZero();

        assertThat(gone(s)).isFalse();
    }

    @Test
    void thePlanItWasStartedFromStaysPlanned() {
        ScheduledWorkout plan = new ScheduledWorkout();
        plan.setWorkout(workout);
        plan.setDate(LocalDate.now());
        plan.setStatus(ScheduleStatus.PLANNED);
        plan = em.persist(plan);
        Session s = open(workout, SIX_HOURS_AGO);
        em.find(Session.class, s.getId()).setScheduledWorkoutId(plan.getId());
        em.flush();

        sweep.sweep();

        em.flush();
        em.clear();
        ScheduledWorkout after = em.find(ScheduledWorkout.class, plan.getId());
        assertThat(after).isNotNull();
        assertThat(after.getStatus()).isEqualTo(ScheduleStatus.PLANNED);
        assertThat(gone(s)).isTrue();
    }

    @Test
    void aTypeChangeWaitingOnItTakesEffect() {
        Exercise waiting = em.find(Exercise.class, bench.getId());
        waiting.setLogType(LogType.WEIGHT_REPS);
        waiting.setPendingLogType(LogType.REPS);
        open(workout, SIX_HOURS_AGO);

        sweep.sweep();

        em.flush();
        em.clear();
        Exercise after = em.find(Exercise.class, bench.getId());
        assertThat(after.getLogType()).isEqualTo(LogType.REPS);
        assertThat(after.getPendingLogType()).isNull();
    }

    @Test
    void aBuiltInsTypeChangeWaitingOnItTakesEffect() {
        Exercise builtIn = new Exercise("Built-in Row");
        builtIn.setCategory(ExerciseCategory.BACK);
        builtIn.setBuiltIn(true);
        builtIn.setLogType(LogType.WEIGHT_REPS);
        builtIn.setPendingLogType(LogType.REPS);
        builtIn = em.persist(builtIn);
        Workout rows = em.persist(new Workout("Rows"));
        em.persist(new WorkoutExercise(rows, builtIn, 0));
        open(rows, SIX_HOURS_AGO);

        assertThat(sweep.sweep()).isEqualTo(1);

        em.flush();
        em.clear();
        Exercise after = em.find(Exercise.class, builtIn.getId());
        assertThat(after.getPendingLogType()).isNull();
        assertThat(after.getLogType()).isEqualTo(LogType.REPS);
    }

    @Test
    void anotherAccountsGoesTooWithItsOwnTypeChange() {
        AppUser other = LoggedIn.newUser(users);
        Workout theirs = new Workout("Theirs");
        theirs.setUserId(other.getId());
        theirs = em.persist(theirs);
        Exercise theirBench = new Exercise("Their Bench");
        theirBench.setCategory(ExerciseCategory.CHEST);
        theirBench.setUserId(other.getId());
        theirBench.setLogType(LogType.WEIGHT_REPS);
        theirBench.setPendingLogType(LogType.TIME);
        theirBench = em.persist(theirBench);
        em.persist(new WorkoutExercise(theirs, theirBench, 0));
        Session theirSession = new Session();
        theirSession.setUserId(other.getId());
        theirSession.setWorkout(theirs);
        theirSession.setDate(LocalDate.now());
        theirSession.setLastActivityAt(SIX_HOURS_AGO);
        theirSession = em.persist(theirSession);
        Session mine = open(workout, SIX_HOURS_AGO);

        assertThat(sweep.sweep()).isEqualTo(2);

        assertThat(gone(mine)).isTrue();
        assertThat(gone(theirSession)).isTrue();
        assertThat(em.find(Exercise.class, theirBench.getId()).getLogType()).isEqualTo(LogType.TIME);
    }

    // --- helpers ---

    private Session open(Workout of, Instant lastActivity) {
        Session s = new Session();
        s.setWorkout(of);
        s.setDate(LocalDate.now());
        s.setStartedAt(lastActivity);
        s.setLastActivityAt(lastActivity);
        s = em.persist(s);
        em.flush();
        return s;
    }

    private boolean gone(Session s) {
        em.flush();
        em.clear();
        return em.find(Session.class, s.getId()) == null;
    }
}
