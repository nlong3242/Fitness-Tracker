package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.matchesPattern;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/* M4: the rate limits (RateLimitFilter), at production's numbers (the test
   config raises them for every other test). Each test uses its own IPs and
   accounts: the limiter lives as long as this test context. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@TestPropertySource(properties = {
    "app.rate-limit.signup-per-hour=5",
    "app.rate-limit.login-per-minute=10",
    "app.rate-limit.requests-per-minute=300",
    "app.rate-limit.writes-per-minute=60",
    "app.rate-limit.heavy-reads-per-minute=30"
})
class RateLimitWebTest {

    private static final AtomicInteger IPS = new AtomicInteger();

    @Autowired MockMvc mvc;

    @Test
    void theSixthWrongInviteCodeInAnHourIsA429() throws Exception {
        String ip = newIp();
        for (int i = 0; i < 5; i++) {
            mvc.perform(from(ip, signup("guess" + i + "@example.com", "guess"))).andExpect(status().isForbidden());
        }

        mvc.perform(from(ip, signup("guess5@example.com", "guess")))
            .andExpect(status().isTooManyRequests())
            .andExpect(header().string("Retry-After", matchesPattern("71[0-9]|720")))   // one more every 12 minutes
            .andExpect(jsonPath("$.errors[0].field").value("(rate)"))
            .andExpect(jsonPath("$.errors[0].message").value("Too many requests. Try again in 12 minutes."));
        // Even with the right code; another IP is unaffected.
        mvc.perform(from(ip, signup("right@example.com", TestAuth.INVITE_CODE))).andExpect(status().isTooManyRequests());
        mvc.perform(from(newIp(), signup("right@example.com", TestAuth.INVITE_CODE))).andExpect(status().isCreated());
    }

    @Test
    void theEleventhLoginInAMinuteFromOneIpIsA429() throws Exception {
        String ip = newIp();
        for (int i = 0; i < 10; i++) {
            mvc.perform(from(ip, login("nobody" + i + "@example.com"))).andExpect(status().isUnauthorized());
        }

        mvc.perform(from(ip, login("nobody10@example.com")))
            .andExpect(status().isTooManyRequests())
            .andExpect(header().string("Retry-After", matchesPattern("[1-6]")));
        mvc.perform(from(newIp(), login("nobody10@example.com"))).andExpect(status().isUnauthorized());
    }

    @Test
    void overviewAndHistoryAreThirtyAMinutePerAccount() throws Exception {
        String bearer = newAccount();
        String overview = "/sessions/overview?weekStart=" + LocalDate.now().minusDays(LocalDate.now().getDayOfWeek().getValue() - 1);
        // 30 at once, plus one every 2 s that comes back while they run.
        bearerInUse = bearer;
        assertThat(allowedInARow(() -> get(overview))).isBetween(30, 33);

        mvc.perform(get("/exercises/1/history").header("Authorization", bearer)).andExpect(status().isTooManyRequests());
        // Other reads aren't held up, and another account isn't either.
        mvc.perform(get("/workouts").header("Authorization", bearer)).andExpect(status().isOk());
        mvc.perform(get(overview).header("Authorization", newAccount())).andExpect(status().isOk());
    }

    @Test
    void sixtyWritesAMinutePerAccount() throws Exception {
        String bearer = newAccount();
        // 60 at once, plus one a second that comes back while they run.
        bearerInUse = bearer;
        assertThat(allowedInARow(() -> json(post("/workouts"), "{\"name\": \"W\"}"))).isBetween(60, 66);

        mvc.perform(json(post("/workouts"), "{\"name\": \"one too many\"}").header("Authorization", bearer))
            .andExpect(status().isTooManyRequests())
            .andExpect(header().string("Retry-After", "1"));
        mvc.perform(get("/workouts").header("Authorization", bearer)).andExpect(status().isOk());
    }

    @Test
    void threeHundredRequestsAMinutePerAccount() throws Exception {
        bearerInUse = newAccount();
        // 300 at once, plus the 5 a second that come back while they run.
        assertThat(allowedInARow(() -> get("/workouts"))).isBetween(300, 330);
    }

    private String bearerInUse;

    // Sends request() as bearerInUse until one isn't a 2xx; how many were.
    private int allowedInARow(java.util.function.Supplier<MockHttpServletRequestBuilder> request) throws Exception {
        int allowed = 0;
        while (allowed < 1000) {
            int status = mvc.perform(request.get().header("Authorization", bearerInUse)).andReturn().getResponse().getStatus();
            if (status < 200 || status > 299) {
                assertThat(status).isEqualTo(429);
                return allowed;
            }
            allowed++;
        }
        return allowed;
    }

    /* A whole workout, done as fast as the requests go (far quicker than a
       real one): 5 exercises x 4 sets, a few edits, the Home and history
       pages along the way, and finish. Never a 429. */
    // A workout's start data and last time's videos run a few queries per
    // exercise: heavy reads, like the overview (Refactor Plan 2, S1-02).
    @Test
    void startDataAndLastVideosAreHeavyReads() throws Exception {
        String bearer = newAccount();
        MvcResult workout = send(json(post("/workouts"), "{\"name\": \"Push\"}"), bearer);
        Integer workoutId = JsonPath.read(workout.getResponse().getContentAsString(), "$.id");
        bearerInUse = bearer;
        assertThat(allowedInARow(() -> get("/workouts/" + workoutId + "/start-data"))).isBetween(30, 33);

        mvc.perform(json(post("/workouts/" + workoutId + "/last-videos"), "{\"exerciseIds\": [], \"setIds\": []}")
            .header("Authorization", bearer)).andExpect(status().isTooManyRequests());
        mvc.perform(get("/workouts").header("Authorization", bearer)).andExpect(status().isOk());
    }

    @Test
    void aWholeNormalWorkoutNeverReachesALimit() throws Exception {
        String bearer = newAccount();
        List<Integer> statuses = new ArrayList<>();
        String monday = LocalDate.now().minusDays(LocalDate.now().getDayOfWeek().getValue() - 1).toString();

        statuses.add(send(get("/sessions/overview?weekStart=" + monday + "&today=" + LocalDate.now()), bearer).getResponse().getStatus());
        MvcResult workout = send(json(post("/workouts"), "{\"name\": \"Push\"}"), bearer);
        Integer workoutId = JsonPath.read(workout.getResponse().getContentAsString(), "$.id");
        List<Integer> exercises = new ArrayList<>();
        for (int e = 0; e < 5; e++) {
            MvcResult ex = send(json(post("/workouts/" + workoutId + "/exercises"),
                "{\"name\": \"Ex " + e + "\", \"category\": \"CHEST\"}"), bearer);
            statuses.add(ex.getResponse().getStatus());
            exercises.add(JsonPath.read(ex.getResponse().getContentAsString(), "$.id"));
        }
        statuses.add(send(get("/workouts"), bearer).getResponse().getStatus());
        MvcResult session = send(post("/workouts/" + workoutId + "/sessions"), bearer);
        statuses.add(session.getResponse().getStatus());
        Integer sessionId = JsonPath.read(session.getResponse().getContentAsString(), "$.id");

        List<Integer> sets = new ArrayList<>();
        for (Integer exerciseId : exercises) {
            statuses.add(send(get("/workouts/" + workoutId + "/exercises/" + exerciseId + "/last-sets"), bearer).getResponse().getStatus());
            statuses.add(send(get("/exercises/" + exerciseId + "/history?page=0&size=20"), bearer).getResponse().getStatus());
            for (int s = 0; s < 4; s++) {
                MvcResult set = send(json(post("/sessions/" + sessionId + "/sets?exerciseId=" + exerciseId),
                    "{\"weight\": " + (50 + s * 5) + ", \"reps\": 8}"), bearer);
                statuses.add(set.getResponse().getStatus());
                sets.add(JsonPath.read(set.getResponse().getContentAsString(), "$.id"));
                statuses.add(send(get("/sessions/" + sessionId + "/sets"), bearer).getResponse().getStatus());
            }
        }
        for (int i = 0; i < 3; i++) {
            statuses.add(send(json(put("/sets/" + sets.get(i)), "{\"weight\": 60, \"reps\": 6}"), bearer).getResponse().getStatus());
        }
        statuses.add(send(delete("/sets/" + sets.get(19)), bearer).getResponse().getStatus());
        statuses.add(send(json(post("/sessions/" + sessionId + "/finish"), "{}"), bearer).getResponse().getStatus());
        statuses.add(send(get("/sessions/overview?weekStart=" + monday + "&today=" + LocalDate.now()), bearer).getResponse().getStatus());

        assertThat(statuses).hasSizeGreaterThan(60).allSatisfy(s -> assertThat(s).isBetween(200, 299));
    }

    private MvcResult send(MockHttpServletRequestBuilder request, String bearer) throws Exception {
        return mvc.perform(request.header("Authorization", bearer)).andReturn();
    }

    private static MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder request, String body) {
        return request.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    private String newAccount() throws Exception {
        String email = "rate" + IPS.incrementAndGet() + "_" + System.nanoTime() + "@example.com";
        String body = mvc.perform(from(newIp(), signup(email, TestAuth.INVITE_CODE)))
            .andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString();
        return "Bearer " + JsonPath.read(body, "$.token");
    }

    // The Lock Screen card's paths need no login (its key is in the path),
    // so they're limited by IP: 60 a minute, as writes, whatever the key.
    @Test
    void theSixtyFirstCardUpdateInAMinuteFromOneIpIsA429() throws Exception {
        String ip = newIp();
        for (int i = 0; i < 60; i++) {
            String key = String.format("%043d", i);
            mvc.perform(from(ip, put("/live-card/" + key).contentType(MediaType.APPLICATION_JSON).content("{}")))
                .andExpect(status().isNotFound());
        }
        mvc.perform(from(ip, put("/live-card/" + "z".repeat(43)).contentType(MediaType.APPLICATION_JSON).content("{}")))
            .andExpect(status().isTooManyRequests());
        mvc.perform(from(ip, delete("/live-card/" + "z".repeat(43)))).andExpect(status().isTooManyRequests());
        mvc.perform(from(newIp(), delete("/live-card/" + "z".repeat(43)))).andExpect(status().isNotFound());
    }

    private static String newIp() {
        int n = IPS.incrementAndGet();
        return "10.9." + (n / 250) + "." + (n % 250 + 1);
    }

    private static MockHttpServletRequestBuilder from(String ip, MockHttpServletRequestBuilder request) {
        return request.with(r -> {
            r.setRemoteAddr(ip);
            return r;
        });
    }

    private static MockHttpServletRequestBuilder signup(String email, String inviteCode) {
        return json(post("/auth/signup"),
            "{\"email\": \"" + email + "\", \"password\": \"correct horse\", \"inviteCode\": \"" + inviteCode + "\"}");
    }

    private static MockHttpServletRequestBuilder login(String email) {
        return json(post("/auth/login"), "{\"email\": \"" + email + "\", \"password\": \"wrong horse\"}");
    }

}
