package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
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

import jakarta.persistence.EntityManager;

/* POST /sets/existing: which of these set ids still exist in this account,
   for the app's set videos (kept on the phone by set id; the video of a set
   not listed is deleted there). Sets of finished and unfinished workouts
   count; deleted ones, missing ids and another account's are left out
   alike; at most 200 ids a call. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ExistingSetsWebTest {

    @Autowired MockMvc mvc;
    @Autowired EntityManager entityManager;

    private String a;
    private long workout;
    private long exercise;

    @BeforeEach
    void setUp() throws Exception {
        a = signup("sets-a@example.com");
        workout = id(send(a, post("/workouts"), "{\"name\": \"Push\"}"));
        exercise = id(send(a, post("/exercises"), "{\"name\": \"Bench\", \"category\": \"CHEST\"}"));
    }

    @Test
    void listsTheAccountsSetsThatStillExist() throws Exception {
        long[] done = workout(true, 2);
        long kept = done[1], deleted = done[2];
        long live = workout(false, 1)[1];
        call(a, delete("/sets/" + deleted)).andExpect(status().isOk());

        assertThat(existing(a, kept, deleted, live, 999_999L)).containsExactly(kept, live);
    }

    @Test
    void setsOfADeletedWorkoutAreGone() throws Exception {
        long[] done = workout(true, 2);
        // As a fresh request (as DeleteSessionCalendarWebTest): the session
        // loaded again, with its sets, not the test transaction's copies.
        entityManager.flush();
        entityManager.clear();
        call(a, delete("/sessions/" + done[0])).andExpect(status().isOk());
        long one = done[1], two = done[2];

        assertThat(existing(a, one, two)).isEmpty();
    }

    @Test
    void anotherAccountsSetsReadAsGone() throws Exception {
        long mine = workout(true, 1)[1];
        String b = signup("sets-b@example.com");

        assertThat(existing(b, mine)).isEmpty();
        assertThat(existing(a, mine)).containsExactly(mine);
    }

    @Test
    void eachIdOnceInOrder() throws Exception {
        long[] done = workout(true, 2);
        long first = done[1], second = done[2];

        assertThat(existing(a, second, first, second)).containsExactly(first, second);
    }

    @Test
    void anEmptyListIsAnEmptyAnswer() throws Exception {
        assertThat(existing(a)).isEmpty();
    }

    @Test
    void upTo200IdsACall() throws Exception {
        String twoHundred = LongStream.rangeClosed(1, 200).mapToObj(Long::toString).collect(Collectors.joining(","));
        send(a, post("/sets/existing"), "{\"ids\": [" + twoHundred + "]}").andExpect(status().isOk());
        send(a, post("/sets/existing"), "{\"ids\": [" + twoHundred + ",201]}").andExpect(status().isBadRequest());
    }

    @Test
    void idsAreRequired() throws Exception {
        send(a, post("/sets/existing"), "{}").andExpect(status().isBadRequest());
        send(a, post("/sets/existing"), "{\"ids\": [1, null]}").andExpect(status().isBadRequest());
        send(a, post("/sets/existing"), "{\"ids\": [\"x\"]}").andExpect(status().isBadRequest());
    }

    @Test
    void needsALogin() throws Exception {
        mvc.perform(post("/sets/existing").contentType(MediaType.APPLICATION_JSON).content("{\"ids\": [1]}"))
            .andExpect(status().isUnauthorized());
    }

    // --- helpers ---

    private List<Long> existing(String bearer, long... ids) throws Exception {
        String list = LongStream.of(ids).mapToObj(Long::toString).collect(Collectors.joining(","));
        String json = send(bearer, post("/sets/existing"), "{\"ids\": [" + list + "]}")
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        List<Number> found = JsonPath.read(json, "$.ids");
        return found.stream().map(Number::longValue).toList();
    }

    // A workout of `workout` with n sets, logged and then finished (or left
    // open: one open at a time, so the open one is made last in each test).
    // → { session id, set ids... }
    private long[] workout(boolean finish, int n) throws Exception {
        long[] ids = new long[n + 1];
        ids[0] = id(send(a, post("/workouts/" + workout + "/sessions"), "{}"));
        for (int i = 1; i <= n; i++) ids[i] = set(a, ids[0]);
        if (finish) send(a, post("/sessions/" + ids[0] + "/finish"), "{}").andExpect(status().isOk());
        return ids;
    }

    private long set(String bearer, long session) throws Exception {
        return id(send(bearer, post("/sessions/" + session + "/sets?exerciseId=" + exercise),
            "{\"weight\": 80, \"reps\": 5}"));
    }

    private ResultActions call(String bearer, MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request.header("Authorization", bearer));
    }

    private ResultActions send(String bearer, MockHttpServletRequestBuilder request, String body) throws Exception {
        return mvc.perform(request.header("Authorization", bearer)
            .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private static long id(ResultActions result) throws Exception {
        return ((Number) JsonPath.read(result.andExpect(status().is2xxSuccessful())
            .andReturn().getResponse().getContentAsString(), "$.id")).longValue();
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
