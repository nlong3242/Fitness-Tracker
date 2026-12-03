package com.tsu2track.fitness_tracker;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.util.stream.Collectors;
import java.util.stream.LongStream;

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

/* What the session endpoints accept: id lists of at most 200 (M9), the
   phone's date for a new workout within a day of the server's (M10), Home's
   dates from 1900 to ten years ahead, and 404 (not an empty 200) for an id
   that isn't there (2-01/3-09). */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class SessionInputsWebTest {

    @Autowired MockMvc mvc;

    private String bearer;
    private long workout;
    private long exercise;

    @BeforeEach
    void setUp() throws Exception {
        bearer = signup("inputs@example.com");
        workout = id(send(post("/workouts"), "{\"name\": \"Upper\"}"));
        exercise = id(send(post("/workouts/" + workout + "/exercises"), "{\"name\": \"Bench\", \"category\": \"CHEST\"}"));
    }

    // ----- M9: id lists -----

    @Test
    void anIdListOver200IsRefused() throws Exception {
        long session = id(send(post("/workouts/" + workout + "/sessions"), "{}"));
        String tooMany = ids(201);
        send(put("/workouts/" + workout + "/exercise-list"), "{\"exerciseIds\": " + tooMany + "}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("exerciseIds"));
        send(post("/sessions/" + session + "/finish"), "{\"exerciseIds\": " + tooMany + "}")
            .andExpect(status().isBadRequest());
        send(post("/sessions/" + session + "/finish"), "{\"orderedExerciseIds\": " + tooMany + "}")
            .andExpect(status().isBadRequest());
        send(post("/sessions/" + session + "/exercises"), "{\"exerciseIds\": " + tooMany + "}")
            .andExpect(status().isBadRequest());
        send(patch("/workouts/" + workout + "/exercises/order"), "{\"orderedExerciseIds\": " + tooMany + "}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("orderedExerciseIds"));
        // Nothing was finished by the refused ones.
        call(get("/sessions/" + session)).andExpect(jsonPath("$.finished").value(false));
    }

    @Test
    void twoHundredIdsAreFineAndUnknownOnesAreSkipped() throws Exception {
        String list = "[" + exercise + ", " + ids(199).substring(1);
        send(put("/workouts/" + workout + "/exercise-list"), "{\"exerciseIds\": " + list + "}")
            .andExpect(status().isNoContent());
        call(get("/workouts/" + workout + "/exercises")).andExpect(jsonPath("$", hasSize(1)));

        long session = id(send(post("/workouts/" + workout + "/sessions"), "{}"));
        send(post("/sessions/" + session + "/finish"), "{\"exerciseIds\": " + list + "}")
            .andExpect(status().isOk());
        call(get("/sessions/" + session + "/exercises")).andExpect(jsonPath("$", hasSize(1)));
    }

    // ----- M10: the phone's date -----

    @Test
    void aStartTakesThePhonesDateWithinADay() throws Exception {
        LocalDate today = LocalDate.now();
        for (LocalDate sent : new LocalDate[] { today.minusDays(1), today, today.plusDays(1) }) {
            long session = id(send(post("/workouts/" + workout + "/sessions"), "{\"date\": \"" + sent + "\"}"));
            call(get("/sessions/" + session)).andExpect(jsonPath("$.date").value(sent.toString()));
            call(delete("/sessions/" + session)).andExpect(status().isOk());
        }
    }

    @Test
    void aDateFurtherOffIsIgnoredForTheServersOwn() throws Exception {
        LocalDate today = LocalDate.now();
        for (LocalDate sent : new LocalDate[] { today.minusDays(2), today.plusDays(2), LocalDate.of(1990, 1, 1) }) {
            long session = id(send(post("/workouts/" + workout + "/sessions"), "{\"date\": \"" + sent + "\"}"));
            call(get("/sessions/" + session)).andExpect(jsonPath("$.date").value(today.toString()));
            call(delete("/sessions/" + session)).andExpect(status().isOk());
        }
        long session = id(send(post("/workouts/" + workout + "/sessions"), "{}"));
        call(get("/sessions/" + session)).andExpect(jsonPath("$.date").value(today.toString()));
    }

    // ----- Home's dates -----

    @Test
    void homeDatesOutsideTheWindowAre400() throws Exception {
        LocalDate tooLate = LocalDate.now().plusYears(10).plusDays(1);
        for (String query : new String[] {
                "/sessions/overview?weekStart=1899-12-25",
                "/sessions/overview?weekStart=" + tooLate,
                "/sessions/overview?weekStart=2026-11-23&today=1899-12-31",
                "/sessions/overview?weekStart=2026-11-23&today=" + tooLate,
                "/sessions/week?weekStart=1899-12-25",
                "/sessions/week?weekStart=" + tooLate }) {
            call(get(query)).andExpect(status().isBadRequest());
        }
        call(get("/sessions/overview?weekStart=1900-01-01&today=1900-01-01")).andExpect(status().isOk());
        call(get("/sessions/week?weekStart=" + LocalDate.now().plusYears(10))).andExpect(status().isOk());
    }

    // ----- 404s for ids that aren't there -----

    @Test
    void missingIdsAre404() throws Exception {
        long missing = 987_654_321L;
        call(post("/workouts/" + missing + "/sessions")).andExpect(status().isNotFound());
        long session = id(send(post("/workouts/" + workout + "/sessions"), "{}"));
        send(post("/sessions/" + missing + "/sets?exerciseId=" + exercise), "{\"weight\": 1, \"reps\": 1}")
            .andExpect(status().isNotFound());
        send(post("/sessions/" + session + "/sets?exerciseId=" + missing), "{\"weight\": 1, \"reps\": 1}")
            .andExpect(status().isNotFound());
        send(put("/sets/" + missing), "{\"weight\": 1, \"reps\": 1}").andExpect(status().isNotFound());
        call(delete("/sets/" + missing)).andExpect(status().isNotFound());
        call(delete("/exercises/" + missing)).andExpect(status().isNotFound());

        // A set deleted already is gone too.
        long set = id(send(post("/sessions/" + session + "/sets?exerciseId=" + exercise), "{\"weight\": 1, \"reps\": 1}"));
        call(delete("/sets/" + set)).andExpect(status().isOk());
        call(delete("/sets/" + set)).andExpect(status().isNotFound());
        send(put("/sets/" + set), "{\"weight\": 1, \"reps\": 1}").andExpect(status().isNotFound());
    }

    // ----- helpers -----

    // [1000001, 1000002, ...]: n ids no exercise has.
    private static String ids(int n) {
        return LongStream.rangeClosed(1, n).map(i -> 1_000_000 + i).mapToObj(Long::toString)
            .collect(Collectors.joining(", ", "[", "]"));
    }

    private String signup(String email) throws Exception {
        String json = mvc.perform(post("/auth/signup").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"" + email + "\", \"password\": \"password123\", \"inviteCode\": \""
                    + TestAuth.INVITE_CODE + "\"}"))
            .andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString();
        return "Bearer " + JsonPath.read(json, "$.token");
    }

    private ResultActions call(MockHttpServletRequestBuilder request) throws Exception {
        return send(request, null);
    }

    private ResultActions send(MockHttpServletRequestBuilder request, String body) throws Exception {
        request.header("Authorization", bearer);
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(body);
        return mvc.perform(request);
    }

    private static long id(ResultActions result) throws Exception {
        String json = result.andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return ((Number) JsonPath.read(json, "$.id")).longValue();
    }
}
