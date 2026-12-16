package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.time.LocalDate;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.service.SessionHistoryService;

/* POST /sessions/{id}/discard-if-empty (SessionHistoryService.discardIfEmpty):
   Finish and auto-end of the workout in progress with nothing logged. An
   empty one goes; one with sets stays (false); a finished one is 409;
   another account's or a gone one is 404. A type change waiting on it
   takes effect. */
@SessionServicesTest
class DiscardIfEmptyTest {

    @Autowired TestEntityManager em;
    @Autowired AppUserRepository users;
    @Autowired SessionHistoryService service;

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
    void anEmptyOneInProgressGoes() {
        Session s = open();

        assertThat(service.discardIfEmpty(s.getId())).isTrue();

        assertThat(gone(s)).isTrue();
    }

    @Test
    void oneWithSetsStays() {
        Session s = open();
        ExerciseSet set = new ExerciseSet();
        set.setSession(em.find(Session.class, s.getId()));
        set.setExercise(em.find(Exercise.class, bench.getId()));
        set.setWeight(60);
        set.setReps(8);
        em.persist(set);
        em.flush();

        assertThat(service.discardIfEmpty(s.getId())).isFalse();

        assertThat(gone(s)).isFalse();
    }

    @Test
    void aFinishedOneIs409() {
        Session s = open();
        em.find(Session.class, s.getId()).setFinished(true);
        em.flush();

        assertThatThrownBy(() -> service.discardIfEmpty(s.getId()))
            .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.CONFLICT));
        assertThat(gone(s)).isFalse();
    }

    @Test
    void anotherAccountsIs404() {
        AppUser other = LoggedIn.newUser(users);
        Workout theirs = new Workout("Theirs");
        theirs.setUserId(other.getId());
        theirs = em.persist(theirs);
        Session s = new Session();
        s.setUserId(other.getId());
        s.setWorkout(theirs);
        s.setDate(LocalDate.now());
        s.setLastActivityAt(Instant.now());
        Session theirSession = em.persist(s);
        em.flush();

        assertThatThrownBy(() -> service.discardIfEmpty(theirSession.getId()))
            .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
        assertThat(gone(theirSession)).isFalse();
    }

    @Test
    void aGoneOneIs404() {
        Session s = open();
        service.discardIfEmpty(s.getId());

        assertThatThrownBy(() -> service.discardIfEmpty(s.getId()))
            .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void aTypeChangeWaitingOnItTakesEffect() {
        Exercise waiting = em.find(Exercise.class, bench.getId());
        waiting.setLogType(LogType.WEIGHT_REPS);
        waiting.setPendingLogType(LogType.REPS);
        Session s = open();

        service.discardIfEmpty(s.getId());

        em.flush();
        em.clear();
        assertThat(em.find(Exercise.class, bench.getId()).getLogType()).isEqualTo(LogType.REPS);
    }

    // --- helpers ---

    private Session open() {
        Session s = new Session();
        s.setWorkout(workout);
        s.setDate(LocalDate.now());
        s.setLastActivityAt(Instant.now());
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
