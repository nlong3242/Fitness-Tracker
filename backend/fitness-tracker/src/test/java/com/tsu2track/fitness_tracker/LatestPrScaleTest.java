package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.Date;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

import com.jayway.jsonpath.JsonPath;
import com.tsu2track.fitness_tracker.security.AuthUser;
import com.tsu2track.fitness_tracker.service.ExerciseHistoryService;
import com.tsu2track.fitness_tracker.service.ExerciseHistoryService.LatestPr;

/* M11: Home's Latest PR on a big account (5,000 finished sessions, 5
   exercises × 4 sets each = 100,000 sets), the worst case for it: the ★
   sets are in the oldest sessions, or there is no ★ at all. It used to
   walk every session; now it's one query, so it stays fast. Seeded with
   plain SQL (ids far above anything else in the test database) and
   committed, so each call runs in its own read-only transaction as in
   production; the account is deleted after each test. Runs on H2 and on
   Postgres (-Ppostgres). */
@SpringBootTest
@AutoConfigureMockMvc
class LatestPrScaleTest {

    private static final int SESSIONS = 5000;
    private static final int SETS_PER_EXERCISE = 4;
    private static final long FIRST_ID = 50_000_000L;
    private static final LocalDate NEWEST = LocalDate.of(2026, 10, 1);
    // The walk this replaced took about 0.5 s on H2 and 21 s on Postgres here;
    // the query takes about 0.1 s on both. Room for a slow CI machine.
    private static final long LIMIT_MS = 300;

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ExerciseHistoryService service;

    private String bearer;
    private long userId;
    private long workoutId;
    private final List<Long> exerciseIds = new ArrayList<>();

    @BeforeEach
    void signUp() throws Exception {
        String json = mvc.perform(post("/auth/signup").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"big@example.com\", \"password\": \"password123\", \"inviteCode\": \""
                    + TestAuth.INVITE_CODE + "\"}"))
            .andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString();
        bearer = "Bearer " + JsonPath.read(json, "$.token");
        userId = ((Number) JsonPath.read(json, "$.user.id")).longValue();
        workoutId = id(mvc.perform(post("/workouts").header("Authorization", bearer)
            .contentType(MediaType.APPLICATION_JSON).content("{\"name\": \"Big Push\"}"))
            .andReturn().getResponse().getContentAsString());
        for (String name : List.of("Bench", "Incline", "Fly", "Dip", "Pushdown")) {
            exerciseIds.add(id(mvc.perform(post("/workouts/" + workoutId + "/exercises").header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\": \"" + name + "\", \"category\": \"CHEST\"}"))
                .andReturn().getResponse().getContentAsString()));
        }
    }

    @AfterEach
    void cleanUp() throws Exception {
        jdbc.update("delete from exercise_set where id >= ?", FIRST_ID);
        jdbc.update("delete from session where id >= ?", FIRST_ID);
        mvc.perform(post("/auth/delete-account").header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"password\": \"password123\"}"))
            .andExpect(status().isNoContent());
    }

    @Test
    void starsInTheOldestSessionsAreFoundQuickly() throws Exception {
        // Weights cycle over a week and climb per set; the first session
        // (the oldest) to hit the top weight holds each ★.
        seed((session, set) -> 40 + (session % 7) + set);
        // Session 6 is the oldest with session % 7 == 6, i.e. the 7th oldest.
        long expected = FIRST_ID + SESSIONS - 1 - 6;

        LatestPr pr = asUser(service::latestPr);
        assertThat(pr.sessionId()).isEqualTo(expected);
        assertThat(pr.exerciseId()).isEqualTo(exerciseIds.get(exerciseIds.size() - 1));   // logged last
        assertThat(pr.sides()).extracting("weight").containsExactly(49.0);

        assertFast("stars in old sessions");
    }

    @Test
    void noStarAnywhereIsFoundQuickly() throws Exception {
        seed((session, set) -> 0);   // 0 kg: no Best set, so no ★

        assertThat(asUser(service::latestPr)).isNull();
        assertFast("no star");
    }

    private void assertFast(String label) throws Exception {
        long latestPr = medianMs(() -> asUser(service::latestPr));
        long overview = medianMs(() -> mvc.perform(get("/sessions/overview?weekStart=2026-09-28&today=2026-10-01")
            .header("Authorization", bearer)).andExpect(status().isOk()));
        System.out.printf("LatestPrScaleTest [%s, %s]: latestPr median %d ms, overview median %d ms%n",
            TestDatabase.postgres() ? "postgres" : "h2", label, latestPr, overview);
        assertThat(latestPr).isLessThan(LIMIT_MS);
    }

    interface Weight { double of(int session, int set); }
    interface Call { Object run() throws Exception; }

    // Session i (0 = the oldest) is on NEWEST - (SESSIONS - 1 - i) days and
    // has id FIRST_ID + (SESSIONS - 1 - i), so newer sessions have smaller
    // ids, as the copies amplify.sql makes do.
    private void seed(Weight weight) {
        List<Object[]> sessions = new ArrayList<>();
        List<Object[]> sets = new ArrayList<>();
        long setId = FIRST_ID;
        for (int i = 0; i < SESSIONS; i++) {
            long sessionId = FIRST_ID + (SESSIONS - 1 - i);
            sessions.add(new Object[] { sessionId, Date.valueOf(NEWEST.minusDays(SESSIONS - 1 - i)), workoutId, userId });
        }
        for (int i = 0; i < SESSIONS; i++) {
            long sessionId = FIRST_ID + (SESSIONS - 1 - i);
            for (long exercise : exerciseIds) {
                for (int k = 0; k < SETS_PER_EXERCISE; k++) {
                    sets.add(new Object[] { setId++, weight.of(i, k), 8, exercise, sessionId });
                }
            }
        }
        jdbc.batchUpdate("insert into session (id, date, finished, workout_id, user_id) values (?, ?, true, ?, ?)", sessions);
        jdbc.batchUpdate("insert into exercise_set (id, weight, reps, exercise_id, session_id, log_type)"
            + " values (?, ?, ?, ?, ?, 'WEIGHT_REPS')", sets);
        // Fresh planner statistics, as autovacuum keeps them in production.
        if (TestDatabase.postgres()) jdbc.execute("ANALYZE");
    }

    private <T> T asUser(java.util.function.Supplier<T> call) {
        LoggedIn.as(new AuthUser(userId, "big@example.com"));
        try {
            return call.get();
        } finally {
            org.springframework.security.core.context.SecurityContextHolder.clearContext();
        }
    }

    private static long medianMs(Call call) throws Exception {
        for (int i = 0; i < 2; i++) call.run();   // warm up
        long[] ms = new long[5];
        for (int i = 0; i < ms.length; i++) {
            long t0 = System.nanoTime();
            call.run();
            ms[i] = (System.nanoTime() - t0) / 1_000_000;
        }
        Arrays.sort(ms);
        return ms[ms.length / 2];
    }

    private static long id(String json) {
        return ((Number) JsonPath.read(json, "$.id")).longValue();
    }
}
