package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

import jakarta.persistence.EntityManager;

/* Deleting a session (DELETE /sessions/{id}) undoes its calendar entry, so
   the calendar doesn't keep showing it Done: a repeating plan's day goes
   back to planned, any other entry goes. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class DeleteSessionCalendarWebTest {

    @Autowired MockMvc mvc;
    @Autowired ScheduledWorkoutRepository scheduledWorkoutRepository;
    @Autowired SessionRepository sessionRepository;
    @Autowired EntityManager entityManager;

    private String bearer;
    private long lower;
    private long squat;

    @BeforeEach
    void setUp() throws Exception {
        bearer = TestApi.signup(mvc, "delete-session@example.com");
        lower = TestApi.id(TestApi.send(mvc, bearer, post("/workouts"), "{\"name\": \"Lower\"}"));
        squat = TestApi.id(TestApi.send(mvc, bearer, post("/exercises"), "{\"name\": \"Squat\", \"category\": \"LEGS\"}"));
    }

    @Test
    void anUnplannedDoneEntryGoesWithItsSession() throws Exception {
        long session = doWorkout();
        long entry = doneEntry(session);

        deleteSession(session);

        assertThat(sessionRepository.findById(session)).isEmpty();
        assertThat(scheduledWorkoutRepository.findById(entry)).isEmpty();
    }

    @Test
    void aRepeatingPlansDayGoesBackToPlanned() throws Exception {
        long session = doWorkout();
        long entry = doneEntry(session);
        ScheduledWorkout fromRule = scheduledWorkoutRepository.findById(entry).orElseThrow();
        fromRule.setRepeatDate(LocalDate.now());
        scheduledWorkoutRepository.saveAndFlush(fromRule);

        deleteSession(session);

        ScheduledWorkout back = scheduledWorkoutRepository.findById(entry).orElseThrow();
        assertThat(back.getStatus()).isEqualTo(ScheduleStatus.PLANNED);
        assertThat(back.getSessionId()).isNull();
    }

    @Test
    void anotherSessionsEntryStays() throws Exception {
        long kept = doWorkout();
        long keptEntry = doneEntry(kept);
        long gone = doWorkout();
        doneEntry(gone);

        deleteSession(gone);

        ScheduledWorkout still = scheduledWorkoutRepository.findById(keptEntry).orElseThrow();
        assertThat(still.getStatus()).isEqualTo(ScheduleStatus.COMPLETED);
        assertThat(still.getSessionId()).isEqualTo(kept);
    }

    // --- helpers ---

    private long doWorkout() throws Exception {
        long session = TestApi.id(TestApi.send(mvc, bearer, post("/workouts/" + lower + "/sessions"), "{}"));
        TestApi.send(mvc, bearer, post("/sessions/" + session + "/sets?exerciseId=" + squat), "{\"weight\": 100, \"reps\": 5}");
        TestApi.send(mvc, bearer, post("/sessions/" + session + "/finish"), "{}");
        return session;
    }

    // The Done entry finishing makes (the app posts it after Finish).
    private long doneEntry(long session) throws Exception {
        return TestApi.id(TestApi.send(mvc, bearer, post("/scheduled-workouts"), "{\"date\": \"" + LocalDate.now() + "\", \"workoutId\": " + lower
            + ", \"status\": \"COMPLETED\", \"sessionId\": " + session + "}"));
    }

    private void deleteSession(long session) throws Exception {
        // As a fresh request: the session loaded again, with its sets
        entityManager.flush();
        entityManager.clear();
        mvc.perform(delete("/sessions/" + session).header("Authorization", bearer))
            .andExpect(status().is2xxSuccessful());
        scheduledWorkoutRepository.flush();
    }
}
