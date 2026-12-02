package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.DayOfWeek;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/* The profile: none until first saved, only the name required, each
   account sees only its own; a new weekly goal is recorded for its week.
   Full stack. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ProfileWebTest {

    // The app's today must be the server's give or take a day (DateWindow).
    @TestBean Clock clock;
    static Clock clock() { return new TestClock(); }

    @Autowired MockMvc mvc;
    @Autowired WeeklyGoalChangeRepository goalChanges;

    private String bearer;

    @BeforeEach
    void signUp() throws Exception {
        bearer = signup("long@example.com");
    }

    @Test
    void noProfileUntilFirstSaved() throws Exception {
        mvc.perform(get("/profile").header("Authorization", bearer)).andExpect(status().isNoContent());
    }

    @Test
    void nameAloneIsEnough() throws Exception {
        save(bearer, "{\"name\": \"  Long  \"}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.name").value("Long"))
            .andExpect(jsonPath("$.birthDate").isEmpty())
            .andExpect(jsonPath("$.userId").doesNotExist());

        mvc.perform(get("/profile").header("Authorization", bearer))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.name").value("Long"));
    }

    @Test
    void savingAgainReplacesEveryField() throws Exception {
        save(bearer, "{\"name\": \"Long\", \"birthDate\": \"2000-05-01\", \"heightCm\": 175, \"weeklyGoal\": 4}")
            .andExpect(jsonPath("$.birthDate").value("2000-05-01"))
            .andExpect(jsonPath("$.heightCm").value(175))
            .andExpect(jsonPath("$.weeklyGoal").value(4));

        save(bearer, "{\"name\": \"Longy\", \"weeklyGoal\": 3}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.name").value("Longy"))
            .andExpect(jsonPath("$.heightCm").isEmpty())
            .andExpect(jsonPath("$.weeklyGoal").value(3));
    }

    @Test
    void nameIsRequired() throws Exception {
        for (String body : new String[] { "{}", "{\"name\": \"\"}", "{\"name\": \"   \"}" }) {
            save(bearer, body)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("name"))
                .andExpect(jsonPath("$.errors[0].message").value("Name is required."));
        }
        mvc.perform(get("/profile").header("Authorization", bearer)).andExpect(status().isNoContent());
    }

    @Test
    void eachFieldIsChecked() throws Exception {
        expectError("{\"name\": \"" + "x".repeat(41) + "\"}", "name", "Name must be 40 characters or fewer.");
        expectError("{\"name\": \"Long\", \"birthDate\": \"" + LocalDate.now().plusDays(1) + "\"}",
            "birthDate", "Date of birth must be in the past.");
        expectError("{\"name\": \"Long\", \"birthDate\": \"" + LocalDate.now().minusYears(121) + "\"}",
            "birthDate", "Date of birth is too far in the past.");
        expectError("{\"name\": \"Long\", \"heightCm\": 99}", "heightCm", "Height must be between 100 and 250 cm.");
        expectError("{\"name\": \"Long\", \"heightCm\": 251}", "heightCm", "Height must be between 100 and 250 cm.");
        expectError("{\"name\": \"Long\", \"weeklyGoal\": 0}", "weeklyGoal", "Weekly goal must be between 1 and 14.");
        expectError("{\"name\": \"Long\", \"weeklyGoal\": 15}", "weeklyGoal", "Weekly goal must be between 1 and 14.");

        save(bearer, "{\"name\": \"" + "x".repeat(40) + "\", \"heightCm\": 250, \"weeklyGoal\": 14}")
            .andExpect(status().isOk());
    }

    // The privacy policy's 16 and over, with a day's slack for a phone a
    // day ahead of the server.
    @Test
    void dateOfBirthMustMakeThemSixteen() throws Exception {
        LocalDate sixteen = LocalDate.now(clock).minusYears(16);
        expectError("{\"name\": \"Long\", \"birthDate\": \"" + sixteen.plusDays(2) + "\"}",
            "birthDate", "You must be 16 or older to use Tsu2Track.");
        expectError("{\"name\": \"Long\", \"birthDate\": \"" + LocalDate.now(clock).minusYears(10) + "\"}",
            "birthDate", "You must be 16 or older to use Tsu2Track.");
        save(bearer, "{\"name\": \"Long\", \"birthDate\": \"" + sixteen.plusDays(1) + "\"}").andExpect(status().isOk());
        save(bearer, "{\"name\": \"Long\", \"birthDate\": \"" + sixteen + "\"}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.birthDate").value(sixteen.toString()));
    }

    @Test
    void eachAccountHasItsOwnProfile() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        String friend = signup("friend@example.com");

        mvc.perform(get("/profile").header("Authorization", friend)).andExpect(status().isNoContent());
        save(friend, "{\"name\": \"Sam\"}").andExpect(jsonPath("$.name").value("Sam"));
        mvc.perform(get("/profile").header("Authorization", bearer)).andExpect(jsonPath("$.name").value("Long"));
    }

    @Test
    void aNewWeeklyGoalIsRecordedForItsWeek() throws Exception {
        LocalDate week = LocalDate.of(2026, 10, 19);
        save(bearer, "{\"name\": \"Long\", \"weeklyGoal\": 3}", week);
        save(bearer, "{\"name\": \"Longy\", \"weeklyGoal\": 3}", week.plusWeeks(1));   // same goal: nothing new
        save(bearer, "{\"name\": \"Long\", \"weeklyGoal\": 4}", week.plusWeeks(2));
        save(bearer, "{\"name\": \"Long\", \"weeklyGoal\": 2}", week.plusWeeks(2));    // same week: replaces it
        save(bearer, "{\"name\": \"Long\"}", week.plusWeeks(3));                          // goal removed
        assertThat(goals()).containsExactly(week + "=3", week.plusWeeks(2) + "=2", week.plusWeeks(3) + "=null");
    }

    @Test
    void withoutAWeekTheServersWeekIsUsed() throws Exception {
        save(bearer, "{\"name\": \"Long\", \"weeklyGoal\": 3}");
        assertThat(goals()).containsExactly(LocalDate.now().with(DayOfWeek.MONDAY) + "=3");
    }

    @Test
    void needsALogin() throws Exception {
        mvc.perform(get("/profile")).andExpect(status().isUnauthorized());
        mvc.perform(put("/profile").contentType(MediaType.APPLICATION_JSON).content("{\"name\": \"Long\"}"))
            .andExpect(status().isUnauthorized());
        mvc.perform(put("/profile/rest-seconds").contentType(MediaType.APPLICATION_JSON).content("{\"seconds\": 90}"))
            .andExpect(status().isUnauthorized());
    }

    // ----- Rest timer length (Settings) -----

    @Test
    void restTimeIsThreeMinutesUntilSet() throws Exception {
        save(bearer, "{\"name\": \"Long\"}").andExpect(jsonPath("$.restSeconds").value(180));
        mvc.perform(get("/profile").header("Authorization", bearer))
            .andExpect(jsonPath("$.restSeconds").value(180));
    }

    @Test
    void restTimeIsSavedAndReadBack() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        saveRest(bearer, "{\"seconds\": 135}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.restSeconds").value(135))
            .andExpect(jsonPath("$.name").value("Long"));
        mvc.perform(get("/profile").header("Authorization", bearer))
            .andExpect(jsonPath("$.restSeconds").value(135));
    }

    @Test
    void savingTheProfileKeepsTheRestTime() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        saveRest(bearer, "{\"seconds\": 240}");
        save(bearer, "{\"name\": \"Longy\", \"weeklyGoal\": 3}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.restSeconds").value(240));
    }

    @Test
    void restTimeIsBetweenFifteenSecondsAndTenMinutes() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        for (String body : new String[] { "{\"seconds\": 14}", "{\"seconds\": 601}", "{\"seconds\": 0}" }) {
            saveRest(bearer, body)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("seconds"))
                .andExpect(jsonPath("$.errors[0].message").value("Rest time must be between 0:15 and 10:00."));
        }
        saveRest(bearer, "{}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].message").value("Rest time is required."));
        saveRest(bearer, "{\"seconds\": 15}").andExpect(status().isOk());
        saveRest(bearer, "{\"seconds\": 600}").andExpect(status().isOk());
    }

    @Test
    void restTimeNeedsAProfile() throws Exception {
        saveRest(bearer, "{\"seconds\": 90}")
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.errors[0].field").value("profile"));
        mvc.perform(get("/profile").header("Authorization", bearer)).andExpect(status().isNoContent());
    }

    @Test
    void eachAccountHasItsOwnRestTime() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        String friend = signup("friend@example.com");
        save(friend, "{\"name\": \"Sam\"}");
        saveRest(friend, "{\"seconds\": 60}");
        mvc.perform(get("/profile").header("Authorization", bearer))
            .andExpect(jsonPath("$.restSeconds").value(180));
    }

    // ----- One-side rest (Settings) -----

    @Test
    void sideRestIsOnAndThirtySecondsUntilSet() throws Exception {
        save(bearer, "{\"name\": \"Long\"}")
            .andExpect(jsonPath("$.sideRestOn").value(true))
            .andExpect(jsonPath("$.sideRestSeconds").value(30));
    }

    @Test
    void sideRestSwitchAndTimeAreSavedSeparately() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        saveSideRest(bearer, "{\"seconds\": 45}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.sideRestSeconds").value(45))
            .andExpect(jsonPath("$.sideRestOn").value(true));
        saveSideRest(bearer, "{\"on\": false}")
            .andExpect(jsonPath("$.sideRestOn").value(false))
            .andExpect(jsonPath("$.sideRestSeconds").value(45));
        // Neither touches the normal rest, and saving the profile keeps both.
        save(bearer, "{\"name\": \"Long\", \"weeklyGoal\": 4}")
            .andExpect(jsonPath("$.sideRestOn").value(false))
            .andExpect(jsonPath("$.sideRestSeconds").value(45))
            .andExpect(jsonPath("$.restSeconds").value(180));
    }

    @Test
    void sideRestIsBetweenFifteenSecondsAndTenMinutes() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        for (String body : new String[] { "{\"seconds\": 14}", "{\"seconds\": 601}" }) {
            saveSideRest(bearer, body)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].message").value("Rest time must be between 0:15 and 10:00."));
        }
        saveSideRest(bearer, "{}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].message").value("Choose on or off, or a rest time."));
        saveSideRest(bearer, "{\"seconds\": 15}").andExpect(status().isOk());
        saveSideRest(bearer, "{\"seconds\": 600}").andExpect(status().isOk());
    }

    @Test
    void sideRestNeedsAProfile() throws Exception {
        saveSideRest(bearer, "{\"on\": false}").andExpect(status().isNotFound());
        mvc.perform(put("/profile/side-rest").contentType(MediaType.APPLICATION_JSON).content("{\"on\": false}"))
            .andExpect(status().isUnauthorized());
    }

    private ResultActions saveSideRest(String bearer, String body) throws Exception {
        return mvc.perform(put("/profile/side-rest").header("Authorization", bearer)
            .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    // ----- Daily step goal (the Steps page) -----

    private static final LocalDate STEP_DAY = LocalDate.of(2026, 10, 21);

    @Test
    void stepGoalIsTenThousandUntilSet() throws Exception {
        save(bearer, "{\"name\": \"Long\"}").andExpect(jsonPath("$.stepGoal").value(10000));
        mvc.perform(get("/profile").header("Authorization", bearer))
            .andExpect(jsonPath("$.stepGoal").value(10000));
        stepGoals(bearer).andExpect(status().isOk()).andExpect(content().json("[]", JsonCompareMode.STRICT));
    }

    @Test
    void stepGoalIsSavedForItsDay() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        saveSteps(bearer, 12000, STEP_DAY)
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.stepGoal").value(12000))
            .andExpect(jsonPath("$.name").value("Long"))
            .andExpect(jsonPath("$.restSeconds").value(180));
        mvc.perform(get("/profile").header("Authorization", bearer))
            .andExpect(jsonPath("$.stepGoal").value(12000));
        stepGoals(bearer).andExpect(content().json(
            "[{\"from\": \"" + STEP_DAY + "\", \"steps\": 12000}]", JsonCompareMode.STRICT));
    }

    @Test
    void stepGoalHistoryIsOldestFirstAndADaysSecondChangeReplacesIt() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        saveSteps(bearer, 12000, STEP_DAY).andExpect(status().isOk());
        saveSteps(bearer, 8000, STEP_DAY.plusDays(5)).andExpect(status().isOk());
        saveSteps(bearer, 9500, STEP_DAY.plusDays(5)).andExpect(status().isOk());   // same day: replaces it
        saveSteps(bearer, 15000, STEP_DAY.plusDays(9)).andExpect(jsonPath("$.stepGoal").value(15000));
        stepGoals(bearer).andExpect(content().json("["
            + "{\"from\": \"" + STEP_DAY + "\", \"steps\": 12000},"
            + "{\"from\": \"" + STEP_DAY.plusDays(5) + "\", \"steps\": 9500},"
            + "{\"from\": \"" + STEP_DAY.plusDays(9) + "\", \"steps\": 15000}]", JsonCompareMode.STRICT));
    }

    @Test
    void aStepGoalChangeCantBeBackdatedAndReplacesOnesDatedLater() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        TestClock.on(clock, STEP_DAY);
        // Tomorrow is the furthest ahead the app's today can be; then
        // today's change, which counts from today on, so tomorrow's goes.
        saveStepsRaw(bearer, "{\"steps\": 12000, \"from\": \"" + STEP_DAY.plusDays(1) + "\"}").andExpect(status().isOk());
        saveStepsRaw(bearer, "{\"steps\": 9000, \"from\": \"" + STEP_DAY + "\"}").andExpect(status().isOk());
        // A month back is kept to yesterday; no date is the server's today.
        saveStepsRaw(bearer, "{\"steps\": 7000, \"from\": \"" + STEP_DAY.minusMonths(1) + "\"}").andExpect(status().isOk());
        stepGoals(bearer).andExpect(content().json(
            "[{\"from\": \"" + STEP_DAY.minusDays(1) + "\", \"steps\": 7000}]", JsonCompareMode.STRICT));
        saveStepsRaw(bearer, "{\"steps\": 6000}").andExpect(jsonPath("$.stepGoal").value(6000));
        stepGoals(bearer).andExpect(content().json("["
            + "{\"from\": \"" + STEP_DAY.minusDays(1) + "\", \"steps\": 7000},"
            + "{\"from\": \"" + STEP_DAY + "\", \"steps\": 6000}]", JsonCompareMode.STRICT));
    }

    @Test
    void stepGoalIsAThousandToFiftyThousandInFiveHundreds() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        TestClock.on(clock, STEP_DAY);
        for (String steps : new String[] { "999", "500", "0", "-500", "50001", "50500", "10250", "1001" }) {
            saveStepsRaw(bearer, "{\"steps\": " + steps + ", \"from\": \"" + STEP_DAY + "\"}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value("steps"))
                .andExpect(jsonPath("$.errors[0].message")
                    .value("Step goal must be between 1,000 and 50,000, in steps of 500."));
        }
        saveStepsRaw(bearer, "{\"from\": \"" + STEP_DAY + "\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].message").value("Step goal is required."));
        saveStepsRaw(bearer, "{\"steps\": 10000, \"from\": \"1899-12-31\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("from"));
        saveStepsRaw(bearer, "{\"steps\": 10000, \"from\": \"" + STEP_DAY.plusYears(11) + "\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("from"));
        stepGoals(bearer).andExpect(content().json("[]", JsonCompareMode.STRICT));
        mvc.perform(get("/profile").header("Authorization", bearer)).andExpect(jsonPath("$.stepGoal").value(10000));

        saveSteps(bearer, 1000, STEP_DAY).andExpect(status().isOk());
        saveSteps(bearer, 50000, STEP_DAY).andExpect(status().isOk());
        saveSteps(bearer, 10500, STEP_DAY).andExpect(jsonPath("$.stepGoal").value(10500));
    }

    @Test
    void savingTheProfileKeepsTheStepGoal() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        saveSteps(bearer, 8500, STEP_DAY);
        save(bearer, "{\"name\": \"Longy\", \"weeklyGoal\": 3}")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.stepGoal").value(8500));
    }

    @Test
    void stepGoalNeedsAProfile() throws Exception {
        saveSteps(bearer, 12000, STEP_DAY)
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.errors[0].field").value("profile"));
        stepGoals(bearer).andExpect(content().json("[]", JsonCompareMode.STRICT));
        mvc.perform(get("/profile").header("Authorization", bearer)).andExpect(status().isNoContent());
    }

    @Test
    void eachAccountHasItsOwnStepGoal() throws Exception {
        save(bearer, "{\"name\": \"Long\"}");
        String friend = signup("friend@example.com");
        save(friend, "{\"name\": \"Sam\"}");
        saveSteps(friend, 6000, STEP_DAY);
        mvc.perform(get("/profile").header("Authorization", bearer)).andExpect(jsonPath("$.stepGoal").value(10000));
        stepGoals(bearer).andExpect(content().json("[]", JsonCompareMode.STRICT));
        stepGoals(friend).andExpect(jsonPath("$[0].steps").value(6000));
    }

    @Test
    void stepGoalNeedsALogin() throws Exception {
        mvc.perform(get("/profile/step-goals")).andExpect(status().isUnauthorized());
        mvc.perform(put("/profile/step-goal").contentType(MediaType.APPLICATION_JSON).content("{\"steps\": 12000}"))
            .andExpect(status().isUnauthorized());
    }

    // On `day` (the server moved there first, as the app's today must be
    // within a day of the server's).
    private ResultActions saveSteps(String bearer, int steps, LocalDate day) throws Exception {
        TestClock.on(clock, day);
        return saveStepsRaw(bearer, "{\"steps\": " + steps + ", \"from\": \"" + day + "\"}");
    }

    private ResultActions saveStepsRaw(String bearer, String body) throws Exception {
        return mvc.perform(put("/profile/step-goal").header("Authorization", bearer)
            .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions stepGoals(String bearer) throws Exception {
        return mvc.perform(get("/profile/step-goals").header("Authorization", bearer));
    }

    private ResultActions saveRest(String bearer, String body) throws Exception {
        return mvc.perform(put("/profile/rest-seconds").header("Authorization", bearer)
            .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private void expectError(String body, String field, String message) throws Exception {
        save(bearer, body)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[*].field", hasItem(field)))
            .andExpect(jsonPath("$.errors[*].message", hasItem(message)));
    }

    private ResultActions save(String bearer, String body) throws Exception {
        TestClock.real(clock);
        return mvc.perform(put("/profile").header("Authorization", bearer)
            .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private ResultActions save(String bearer, String body, LocalDate weekStart) throws Exception {
        TestClock.on(clock, weekStart);
        return mvc.perform(put("/profile").param("weekStart", weekStart.toString()).header("Authorization", bearer)
            .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isOk());
    }

    // "week=goal", oldest first (only this test's account has any).
    private List<String> goals() {
        return goalChanges.findAll().stream()
            .sorted((x, y) -> x.getWeekStart().compareTo(y.getWeekStart()))
            .map(c -> c.getWeekStart() + "=" + c.getWeeklyGoal()).toList();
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
