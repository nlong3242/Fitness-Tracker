package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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
