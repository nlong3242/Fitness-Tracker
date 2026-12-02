package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/* Agent 5's limits on what a user can send (review §7: M13, 3-04 to 3-08,
   3-10, 3-12, 8-04), full stack. The server's date is fixed at Monday
   2 March 2026 (the Clock bean), so the date window runs 1900-01-01 to
   2036-03-02 and the app's "today" may be 1 to 3 March. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class InputLimitsWebTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 3, 2);
    private static final ZoneId ZONE = ZoneId.systemDefault();

    @TestBean Clock clock;

    static Clock clock() {
        return Clock.fixed(TODAY.atTime(12, 0).atZone(ZONE).toInstant(), ZONE);
    }

    @Autowired MockMvc mvc;
    @Autowired WorkoutRepeatRepository repeats;
    @Autowired WeeklyGoalChangeRepository goalChanges;

    private String bearer;
    private long userId;
    private long workout;
    private long exercise;

    @BeforeEach
    void setUp() throws Exception {
        String json = mvc.perform(post("/auth/signup").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"limits@example.com\", \"password\": \"password123\", \"inviteCode\": \""
                    + TestAuth.INVITE_CODE + "\"}"))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        bearer = "Bearer " + JsonPath.read(json, "$.token");
        userId = ((Number) JsonPath.read(json, "$.user.id")).longValue();
        workout = id(call(post("/workouts"), "{\"name\": \"Upper\"}"));
        exercise = id(call(post("/workouts/" + workout + "/exercises"), "{\"name\": \"Bench\", \"category\": \"CHEST\"}"));
    }

    // --- 3-04: set numbers ---

    @Test
    void setWeightAndRepsHaveACeiling() throws Exception {
        long session = id(call(post("/workouts/" + workout + "/sessions"), "{}"));
        String url = "/sessions/" + session + "/sets?exerciseId=" + exercise;

        call(post(url), "{\"weight\": 2000, \"reps\": 9999}").andExpect(status().isOk());
        call(post(url), "{\"weight\": 2000.5, \"reps\": 5}").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("weight"));
        call(post(url), "{\"weight\": 1e308, \"reps\": 5}").andExpect(status().isBadRequest());
        call(post(url), "{\"weight\": 100, \"reps\": 10000}").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("reps"));
        call(post(url), "{\"weight\": 100, \"reps\": 2147483647}").andExpect(status().isBadRequest());
        for (String bad : new String[] { "\"NaN\"", "\"Infinity\"", "\"-Infinity\"", "1e400" }) {
            call(post(url), "{\"weight\": " + bad + ", \"reps\": 5}").andExpect(status().isBadRequest());
        }
        long set = id(call(post(url), "{\"weight\": 50, \"reps\": 5}"));
        call(put("/sets/" + set), "{\"weight\": 1e9, \"reps\": 5}").andExpect(status().isBadRequest());
        call(put("/sets/" + set), "{\"weight\": 50, \"reps\": 99999}").andExpect(status().isBadRequest());
    }

    // RIR (reps in reserve): 0 to 10, a whole number, optional; kept, changed and cleared.
    @Test
    void rirIsZeroToTen() throws Exception {
        long session = id(call(post("/workouts/" + workout + "/sessions"), "{}"));
        String url = "/sessions/" + session + "/sets?exerciseId=" + exercise;

        call(post(url), "{\"weight\": 60, \"reps\": 5, \"rir\": 0}").andExpect(status().isOk())
            .andExpect(jsonPath("$.rir").value(0));
        long set = id(call(post(url), "{\"weight\": 60, \"reps\": 5, \"rir\": 10}"));
        call(post(url), "{\"weight\": 60, \"reps\": 5, \"rir\": 11}").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("rir"));
        call(post(url), "{\"weight\": 60, \"reps\": 5, \"rir\": -1}").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("rir"));
        expectInvalid(call(post(url), "{\"weight\": 60, \"reps\": 5, \"rir\": 1.5}"), "rir");
        call(post(url), "{\"weight\": 60, \"reps\": 5}").andExpect(status().isOk())
            .andExpect(jsonPath("$.rir").doesNotExist());

        call(put("/sets/" + set), "{\"weight\": 60, \"reps\": 5, \"rir\": 3}").andExpect(status().isOk())
            .andExpect(jsonPath("$.rir").value(3));
        call(put("/sets/" + set), "{\"weight\": 60, \"reps\": 5, \"rir\": 12}").andExpect(status().isBadRequest());
        // Every number is replaced: left out, it's cleared.
        call(put("/sets/" + set), "{\"weight\": 60, \"reps\": 5}").andExpect(status().isOk())
            .andExpect(jsonPath("$.rir").doesNotExist());
    }

    // --- whole numbers stay whole: 5.5 reps was cut to 5, 150.5 cm taken ---

    @Test
    void aDecimalInAWholeNumberFieldIsRejected() throws Exception {
        long session = id(call(post("/workouts/" + workout + "/sessions"), "{}"));
        String url = "/sessions/" + session + "/sets?exerciseId=" + exercise;

        expectInvalid(call(post(url), "{\"weight\": 50, \"reps\": 5.5}"), "reps");
        long set = id(call(post(url), "{\"weight\": 50.5, \"reps\": 5}"));   // weight may be a decimal
        expectInvalid(call(put("/sets/" + set), "{\"weight\": 50, \"reps\": 6.5}"), "reps");
        call(get("/sessions/" + session + "/sets"), null).andExpect(status().isOk())
            .andExpect(jsonPath("$", hasSize(1)))
            .andExpect(jsonPath("$[0].reps").value(5));

        expectInvalid(call(put("/profile"), "{\"name\": \"P\", \"heightCm\": 150.5}"), "heightCm");
        expectInvalid(call(put("/profile"), "{\"name\": \"P\", \"weeklyGoal\": 3.5}"), "weeklyGoal");
        call(put("/profile"), "{\"name\": \"P\", \"heightCm\": 150, \"weeklyGoal\": 3}").andExpect(status().isOk())
            .andExpect(jsonPath("$.heightCm").value(150));
        expectInvalid(call(put("/profile/rest-seconds"), "{\"seconds\": 90.5}"), "seconds");
        call(put("/profile/rest-seconds"), "{\"seconds\": 90}").andExpect(status().isOk());
        expectInvalid(call(put("/workouts/" + workout + "/repeat"), "{\"everyDays\": 2.5}"), "everyDays");
        // Ids too (Long), in a body and in a list.
        expectInvalid(call(post("/scheduled-workouts"),
            "{\"workoutId\": " + workout + ".5, \"date\": \"2026-03-03\"}"), "workoutId");
        expectInvalid(call(patch("/workouts/" + workout + "/exercises/order"),
            "{\"orderedExerciseIds\": [" + exercise + ".5]}"), "orderedExerciseIds[0]");
    }

    private static void expectInvalid(ResultActions result, String field) throws Exception {
        result.andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.status").value(400))
            .andExpect(jsonPath("$.error").value("Validation failed"))
            .andExpect(jsonPath("$.errors[0].field").value(field))
            .andExpect(jsonPath("$.errors[0].message").value("invalid value"));
    }

    // --- 3-10: body weight, checked after rounding ---

    @Test
    void bodyWeightIs20To500AfterRounding() throws Exception {
        call(put("/bodyweight/2026-03-01"), "{\"weightKg\": 19.96}").andExpect(status().isOk())
            .andExpect(jsonPath("$.weightKg").value(20.0));
        call(put("/bodyweight/2026-03-01"), "{\"weightKg\": 500.04}").andExpect(status().isOk())
            .andExpect(jsonPath("$.weightKg").value(500.0));
        for (String bad : new String[] { "19.94", "500.05", "0.01", "1e308", "\"NaN\"", "\"Infinity\"" }) {
            call(put("/bodyweight/2026-03-01"), "{\"weightKg\": " + bad + "}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("weightKg"));
        }
    }

    // --- 3-05: notes ---

    @Test
    void notesAreAtMost5000Characters() throws Exception {
        String ok = "n".repeat(5000);
        call(put("/exercises/" + exercise + "/note"), "{\"content\": \"" + ok + "\"}").andExpect(status().isOk());
        call(put("/exercises/" + exercise + "/note"), "{\"content\": \"" + ok + "x\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("content"));

        String list = mvc.perform(get("/exercises").header("Authorization", bearer)).andReturn().getResponse().getContentAsString();
        java.util.List<Number> builtIns = JsonPath.read(list, "$[?(@.builtIn == true)].id");
        long builtIn = builtIns.get(0).longValue();
        call(put("/exercises/" + builtIn + "/note"), "{\"content\": \"" + ok + "x\"}").andExpect(status().isBadRequest());
    }

    // --- 3-06: the date window ---

    @Test
    void datesOutsideTheWindowAreRejected() throws Exception {
        String tooLate = TODAY.plusYears(10).plusDays(1).toString();
        String lastOk = TODAY.plusYears(10).toString();

        call(put("/bodyweight/1899-12-31"), "{\"weightKg\": 80}").andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("date"));
        call(put("/bodyweight/1900-01-01"), "{\"weightKg\": 80}").andExpect(status().isOk());
        call(put("/bodyweight/2026-02-30"), "{\"weightKg\": 80}").andExpect(status().isBadRequest())   // not the 28th
            .andExpect(jsonPath("$.errors[0].field").value("date"));
        call(put("/bodyweight/+999999999-12-31"), "{\"weightKg\": 80}").andExpect(status().isBadRequest());
        call(delete("/bodyweight/-999999999-01-01"), null).andExpect(status().isBadRequest());
        call(get("/bodyweight/summary?today=" + tooLate), null).andExpect(status().isBadRequest());

        call(post("/scheduled-workouts"), "{\"date\": \"" + tooLate + "\", \"workoutId\": " + workout + "}")
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("date"));
        call(post("/scheduled-workouts"), "{\"date\": \"-999999999-01-01\", \"workoutId\": " + workout + "}")
            .andExpect(status().isBadRequest());
        long plan = id(call(post("/scheduled-workouts"), "{\"date\": \"" + lastOk + "\", \"workoutId\": " + workout + "}"));
        call(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch("/scheduled-workouts/" + plan),
            "{\"date\": \"+999999999-12-31\"}").andExpect(status().isBadRequest());
        call(get("/scheduled-workouts?from=1899-12-01&to=1900-01-31"), null).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("from"));
        call(get("/scheduled-workouts/by-date/" + tooLate), null).andExpect(status().isBadRequest());

        call(put("/workouts/" + workout + "/repeat"), "{\"everyDays\": 7, \"startDate\": \"" + tooLate + "\"}")
            .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errors[0].field").value("startDate"));
        call(put("/workouts/" + workout + "/repeat"), "{\"everyDays\": 7, \"endDate\": \"+999999999-12-31\"}")
            .andExpect(status().isBadRequest());
        call(get("/workouts/" + workout + "/repeat?today=%2B999999999-12-31"), null).andExpect(status().isBadRequest());

        call(put("/profile"), "{\"name\": \"P\", \"birthDate\": \"-999999999-01-01\"}").andExpect(status().isBadRequest());
    }

    // --- 3-08: the app's today stays within a day of the server's ---

    @Test
    void aRepeatRuleCantBeBackdated() throws Exception {
        // Claiming it's 1900 doesn't make a 1900 start "today".
        call(put("/workouts/" + workout + "/repeat?today=1900-01-01"), "{\"everyDays\": 1, \"startDate\": \"1900-01-01\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("startDate"));
        // A start left out is the (kept) today: a day ahead at most.
        call(put("/workouts/" + workout + "/repeat?today=2026-06-01"), "{\"weekdays\": 127}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.startDate").value("2026-03-03"));
        // The phone a day behind is fine.
        call(put("/workouts/" + workout + "/repeat?today=2026-03-01"), "{\"weekdays\": 1}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.startDate").value("2026-03-01"));
        // Stopping "from 1900" stops from yesterday at the earliest: the rule
        // that started on 1 March ends on 28 February, i.e. goes.
        call(delete("/workouts/" + workout + "/repeat?today=1900-01-01"), null).andExpect(status().isOk());
        assertThat(repeats.findByWorkout_IdOrderByStartDateAsc(workout)).isEmpty();
    }

    @Test
    void aWeeklyGoalChangeCantBeBackdated() throws Exception {
        call(put("/profile?weekStart=2020-01-06"), "{\"name\": \"P\", \"weeklyGoal\": 4}").andExpect(status().isOk());

        assertThat(goalChanges.findByUserIdOrderByWeekStartAsc(userId))
            .extracting(WeeklyGoalChange::getWeekStart)
            .containsExactly(LocalDate.of(2026, 2, 23));   // the week of 1 March, the earliest allowed
    }

    // --- 3-07 and 8-04: history paging ---

    @Test
    void historyPagingCantOverflowAndOnlyPageOneHasTheTrend() throws Exception {
        long session = id(call(post("/workouts/" + workout + "/sessions"), "{}"));
        call(post("/sessions/" + session + "/sets?exerciseId=" + exercise), "{\"weight\": 50, \"reps\": 5}");
        call(post("/sessions/" + session + "/finish"), "{}").andExpect(status().isOk());

        call(get("/exercises/" + exercise + "/history?page=0&size=1"), null).andExpect(status().isOk())
            .andExpect(jsonPath("$.sessions", hasSize(1)))
            .andExpect(jsonPath("$.trend.points", hasSize(1)));
        call(get("/exercises/" + exercise + "/history?page=1&size=1"), null).andExpect(status().isOk())
            .andExpect(jsonPath("$.trend", nullValue()));
        call(get("/exercises/" + exercise + "/history?page=2147483647&size=50"), null).andExpect(status().isOk())
            .andExpect(jsonPath("$.sessions", hasSize(0)))
            .andExpect(jsonPath("$.hasMore").value(false));
        // A workout's past sessions page the same way (it was a 500, found on staging).
        call(get("/workouts/" + workout + "/sessions?page=2147483647&size=50"), null).andExpect(status().isOk())
            .andExpect(jsonPath("$.content", hasSize(0)));
    }

    // --- M13: Home's next plan doesn't expand rules up to a far plan ---

    @Test
    void aFarPlanIsStillNextButRulesStopAt400Days() throws Exception {
        long other = id(call(post("/workouts"), "{\"name\": \"Far\"}"));
        String far = TODAY.plusYears(10).toString();
        call(post("/scheduled-workouts"), "{\"date\": \"" + far + "\", \"workoutId\": " + other + "}")
            .andExpect(status().isOk());

        call(get("/sessions/overview?weekStart=2026-03-02&today=2026-03-02"), null).andExpect(status().isOk())
            .andExpect(jsonPath("$.nextPlanned.date").value(far));

        // A rule that starts in 300 days comes first.
        call(put("/workouts/" + workout + "/repeat"), "{\"everyDays\": 365, \"startDate\": \""
            + TODAY.plusDays(300) + "\"}").andExpect(status().isOk());
        call(get("/sessions/overview?weekStart=2026-03-02&today=2026-03-02"), null).andExpect(status().isOk())
            .andExpect(jsonPath("$.nextPlanned.date").value(TODAY.plusDays(300).toString()));
    }

    // --- 3-12: one error shape, with a safe message ---

    @Test
    void everyErrorHasTheStandardShape() throws Exception {
        call(get("/workouts/987654321/repeat"), null).andExpect(status().isNotFound())
            .andExpect(jsonPath("$.status").value(404))
            .andExpect(jsonPath("$.error").value("Not Found"))
            .andExpect(jsonPath("$.path").value("/workouts/987654321/repeat"))
            .andExpect(jsonPath("$.errors[0].message").value("Workout not found"));
        call(get("/bodyweight/summary"), null).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("today"))
            .andExpect(jsonPath("$.errors[0].message").value("is required"));
        call(get("/bodyweight/summary?today=2026-02-30"), null).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("today"))
            .andExpect(jsonPath("$.errors[0].message").value("invalid value"));
        call(get("/exercises/abc"), null).andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("id"));
        call(get("/no-such-thing"), null).andExpect(status().isNotFound())
            .andExpect(jsonPath("$.errors[0].message").value("Not Found"));
        call(delete("/workouts"), null).andExpect(status().isMethodNotAllowed())
            .andExpect(jsonPath("$.status").value(405));
    }

    private ResultActions call(MockHttpServletRequestBuilder request, String body) throws Exception {
        request.header("Authorization", bearer);
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(body);
        return mvc.perform(request);
    }

    private static long id(ResultActions result) throws Exception {
        String json = result.andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return ((Number) JsonPath.read(json, "$.id")).longValue();
    }
}
