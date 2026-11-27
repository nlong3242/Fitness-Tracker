package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/* A row on Past sessions: its sets, its volume (weight × reps) and
   whether it has the workout's most volume of the finished ones. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class PastSessionsWebTest {

    @Autowired MockMvc mvc;

    private String bearer;
    private long workout;
    private long exercise;

    @BeforeEach
    void setUp() throws Exception {
        bearer = signup("past@example.com");
        workout = idOf(send(post("/workouts"), "{\"name\": \"Push\"}"));
        exercise = idOf(send(post("/exercises"), "{\"name\": \"Zz Press\", \"category\": \"CHEST\"}"));
    }

    @Test
    void eachSessionHasItsSetsAndVolumeAndTheBestIsMarked() throws Exception {
        long first = session(new double[][] { { 50, 10 }, { 50, 8 } }, true);   // 900
        long second = session(new double[][] { { 60, 10 }, { 60, 10 } }, true); // 1200
        long third = session(new double[][] { { 40, 5 } }, true);               // 200

        String page = pastPage(0, 5);
        assertThat(JsonPath.<List<Number>>read(page, "$.content[*].id").stream().map(Number::longValue))
            .containsExactly(third, second, first);
        assertThat(JsonPath.<List<Integer>>read(page, "$.content[*].sets")).containsExactly(1, 2, 2);
        assertThat(JsonPath.<List<Number>>read(page, "$.content[*].volume").stream().map(Number::doubleValue))
            .containsExactly(200.0, 1200.0, 900.0);
        assertThat(JsonPath.<List<Boolean>>read(page, "$.content[*].bestVolume")).containsExactly(false, true, false);
    }

    @Test
    void theBestIsMarkedOnWhicheverPageItIsOn() throws Exception {
        long best = session(new double[][] { { 100, 10 } }, true);
        session(new double[][] { { 10, 10 } }, true);
        assertThat(JsonPath.<List<Boolean>>read(pastPage(0, 1), "$.content[*].bestVolume")).containsExactly(false);
        String older = pastPage(1, 1);
        assertThat(((Number) JsonPath.read(older, "$.content[0].id")).longValue()).isEqualTo(best);
        assertThat(JsonPath.<List<Boolean>>read(older, "$.content[*].bestVolume")).containsExactly(true);
    }

    @Test
    void anUnfinishedOneIsNotTheBestAndAnEmptyOneHasNoSets() throws Exception {
        session(new double[][] { { 50, 10 } }, true);
        session(new double[][] { { 200, 10 } }, false);
        String page = pastPage(0, 5);
        assertThat(JsonPath.<List<Boolean>>read(page, "$.content[*].bestVolume")).containsExactly(false, true);

        long empty = idOf(send(post("/workouts"), "{\"name\": \"Empty\"}"));
        long s = idOf(mvc.perform(post("/workouts/" + empty + "/sessions").header("Authorization", bearer))
            .andReturn().getResponse().getContentAsString());
        mvc.perform(post("/sessions/" + s + "/finish").header("Authorization", bearer));
        String none = mvc.perform(get("/workouts/" + empty + "/sessions").header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(JsonPath.<List<Integer>>read(none, "$.content[*].sets")).allMatch(n -> n == 0);
        assertThat(JsonPath.<List<Boolean>>read(none, "$.content[*].bestVolume")).allMatch(b -> !b);
    }

    @Test
    void bodyweightSetsCountButAddNoVolume() throws Exception {
        session(new double[][] { { 0, 12 }, { 0, 10 } }, true);
        String page = pastPage(0, 5);
        assertThat(JsonPath.<List<Integer>>read(page, "$.content[*].sets")).containsExactly(2);
        assertThat(JsonPath.<List<Number>>read(page, "$.content[*].volume").get(0).doubleValue()).isZero();
        assertThat(JsonPath.<List<Boolean>>read(page, "$.content[*].bestVolume")).containsExactly(false);
    }

    @Test
    void lastTimesTotalsSayWhichDayTheyAreFrom() throws Exception {
        long first = session(new double[][] { { 50, 10 } }, true);
        long second = session(new double[][] { { 60, 10 } }, true);
        String prev = mvc.perform(get("/workouts/" + workout + "/sessions/" + second + "/previous-totals").header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String firstDate = JsonPath.read(mvc.perform(get("/sessions/" + first).header("Authorization", bearer))
            .andReturn().getResponse().getContentAsString(), "$.date");
        assertThat((String) JsonPath.read(prev, "$.date")).isEqualTo(firstDate);
        assertThat(((Number) JsonPath.read(prev, "$.volume")).doubleValue()).isEqualTo(500.0);
    }

    // ----- helpers -----

    private long session(double[][] sets, boolean finish) throws Exception {
        long id = idOf(mvc.perform(post("/workouts/" + workout + "/sessions").header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        for (double[] set : sets) {
            mvc.perform(post("/sessions/" + id + "/sets").param("exerciseId", String.valueOf(exercise))
                    .header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"weight\": " + set[0] + ", \"reps\": " + (int) set[1] + "}"))
                .andExpect(status().isOk());
        }
        if (finish) mvc.perform(post("/sessions/" + id + "/finish").header("Authorization", bearer)).andExpect(status().isOk());
        return id;
    }

    private String pastPage(int page, int size) throws Exception {
        return mvc.perform(get("/workouts/" + workout + "/sessions").param("page", "" + page).param("size", "" + size)
                .header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private String send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder req, String body) throws Exception {
        return mvc.perform(req.header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().is2xxSuccessful()).andReturn().getResponse().getContentAsString();
    }

    private static long idOf(String json) {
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
