package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/* A session is on one calendar entry only (scheduled_workout.session_id is
   unique). Naming one that's already on another entry, on create or
   update, is a 409 in the usual error shape, not a 500; the entry it's on
   keeps it, and an entry naming its own session again is fine. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class CalendarSessionTakenWebTest {

    @Autowired MockMvc mvc;
    @Autowired ScheduledWorkoutRepository scheduledWorkoutRepository;

    private String bearer;
    private long lower;
    private long session;

    @BeforeEach
    void setUp() throws Exception {
        bearer = signup("calendar-session-taken@example.com");
        lower = id(ok(send(post("/workouts"), "{\"name\": \"Lower\"}")));
        long squat = id(ok(send(post("/exercises"), "{\"name\": \"Squat\", \"category\": \"LEGS\"}")));
        session = id(ok(send(post("/workouts/" + lower + "/sessions"), "{}")));
        ok(send(post("/sessions/" + session + "/sets?exerciseId=" + squat), "{\"weight\": 100, \"reps\": 5}"));
        ok(send(post("/sessions/" + session + "/finish"), "{}"));
    }

    @Test
    void aSecondEntryForTheSameSessionIsAConflict() throws Exception {
        long first = id(ok(send(post("/scheduled-workouts"), doneEntry(session))));

        send(post("/scheduled-workouts"), doneEntry(session))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.status").value(409))
            .andExpect(jsonPath("$.error").value("Conflict"))
            .andExpect(jsonPath("$.path").value("/scheduled-workouts"))
            .andExpect(jsonPath("$.errors[0].field").value("(request)"))
            .andExpect(jsonPath("$.errors[0].message").value("That workout is already on the calendar"));

        assertThat(scheduledWorkoutRepository.findBySession_Id(session)).hasValueSatisfying(
            entry -> assertThat(entry.getId()).isEqualTo(first));
    }

    @Test
    void movingAnotherEntryOntoTheSessionIsAConflict() throws Exception {
        long first = id(ok(send(post("/scheduled-workouts"), doneEntry(session))));
        long other = id(ok(send(post("/scheduled-workouts"),
            "{\"date\": \"" + LocalDate.now().plusDays(1) + "\", \"workoutId\": " + lower + "}")));

        send(patch("/scheduled-workouts/" + other), "{\"sessionId\": " + session + "}")
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.errors[0].message").value("That workout is already on the calendar"));

        // Its own session again is no conflict.
        ok(send(patch("/scheduled-workouts/" + first), "{\"sessionId\": " + session + ", \"notes\": \"done\"}"));
        assertThat(scheduledWorkoutRepository.findById(other).orElseThrow().getSessionId()).isNull();
    }

    // --- helpers ---

    private String doneEntry(long sessionId) {
        return "{\"date\": \"" + LocalDate.now() + "\", \"workoutId\": " + lower
            + ", \"status\": \"COMPLETED\", \"sessionId\": " + sessionId + "}";
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String body) throws Exception {
        return mvc.perform(request.header("Authorization", bearer)
            .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private static String ok(ResultActions result) throws Exception {
        return result.andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private static long id(String json) {
        return ((Number) JsonPath.read(json, "$.id")).longValue();
    }

    private String signup(String email) throws Exception {
        String json = mvc.perform(post("/auth/signup").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"" + email + "\", \"password\": \"password123\", \"inviteCode\": \""
                    + TestAuth.INVITE_CODE + "\"}"))
            .andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString();
        return "Bearer " + JsonPath.read(json, "$.token");
    }
}
