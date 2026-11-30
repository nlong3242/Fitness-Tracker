package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/* POST /auth/delete-account (AccountService): with the password, the
   account and everything it owns go; another account's data and the
   shared built-ins stay. Full stack. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class DeleteAccountWebTest {

    private static final LocalDate DAY = LocalDate.of(2026, 3, 2);

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;

    private String a;
    private String b;
    private long aId;
    private long bId;

    @BeforeEach
    void bothAccountsHaveData() throws Exception {
        a = signup("a@example.com");
        b = signup("b@example.com");
        aId = userId(a);
        bId = userId(b);
        for (String bearer : List.of(a, b)) fill(bearer);
    }

    // One of most things: a workout with a custom exercise, a finished and
    // an open session with sets, a plan, a weigh-in, a note on a built-in,
    // a profile with a weekly and a step goal, a profile photo.
    private void fill(String bearer) throws Exception {
        send(bearer, put("/profile"), "{\"name\": \"Long\", \"weeklyGoal\": 3}").andExpect(status().isOk());
        send(bearer, put("/profile/step-goal"), "{\"steps\": 12000}").andExpect(status().isOk());
        long workout = id(send(bearer, post("/workouts"), "{\"name\": \"Upper\"}"));
        long exercise = id(send(bearer, post("/workouts/" + workout + "/exercises"),
            "{\"name\": \"Bench\", \"category\": \"CHEST\"}"));
        long done = id(send(bearer, post("/workouts/" + workout + "/sessions"), null));
        send(bearer, post("/sessions/" + done + "/sets?exerciseId=" + exercise), "{\"weight\": 100, \"reps\": 5}");
        send(bearer, post("/sessions/" + done + "/finish"), null);
        long open = id(send(bearer, post("/workouts/" + workout + "/sessions"), null));
        send(bearer, post("/sessions/" + open + "/sets?exerciseId=" + exercise), "{\"weight\": 60, \"reps\": 8}");
        send(bearer, post("/scheduled-workouts"), "{\"date\": \"" + DAY + "\", \"workoutId\": " + workout + "}");
        send(bearer, put("/bodyweight/" + DAY), "{\"weightKg\": 80}");
        long builtIn = jdbc.queryForObject("select min(id) from exercise where built_in = true", Long.class);
        send(bearer, put("/exercises/" + builtIn + "/note"), "{\"content\": \"elbows in\"}");
        mvc.perform(put("/profile/photo").header("Authorization", bearer)
                .contentType(MediaType.IMAGE_PNG).content(ProfilePhotoWebTest.png(300, 300)))
            .andExpect(status().isNoContent());
    }

    @Test
    void deletesTheAccountAndEverythingItOwns() throws Exception {
        long builtIns = jdbc.queryForObject("select count(*) from exercise where built_in = true", Long.class);
        assertThat(ownedRows(aId)).isPositive();
        assertThat(stepGoalRows(aId)).isEqualTo(1);

        send(a, post("/auth/delete-account"), "{\"password\": \"password123\"}").andExpect(status().isNoContent());

        assertThat(ownedRows(aId)).isZero();
        assertThat(stepGoalRows(aId)).isZero();
        assertThat(stepGoalRows(bId)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from profile_photo where user_id = ?", Long.class, aId)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from profile_photo where user_id = ?", Long.class, bId)).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from app_user where id = ?", Long.class, aId)).isZero();
        // Its token no longer works, and the email can't log in.
        call(a, get("/auth/me")).andExpect(status().isUnauthorized());
        mvc.perform(post("/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"a@example.com\", \"password\": \"password123\"}"))
            .andExpect(status().isUnauthorized());

        // B and the built-ins are untouched.
        call(b, get("/workouts")).andExpect(jsonPath("$[0].name").value("Upper"));
        assertThat(ownedRows(bId)).isPositive();
        assertThat(jdbc.queryForObject("select count(*) from exercise where built_in = true", Long.class))
            .isEqualTo(builtIns);
    }

    @Test
    void aWrongPasswordDeletesNothing() throws Exception {
        long before = ownedRows(aId);
        send(a, post("/auth/delete-account"), "{\"password\": \"wrong-one\"}")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("password"));
        send(a, post("/auth/delete-account"), "{\"password\": \"\"}").andExpect(status().isBadRequest());
        assertThat(ownedRows(aId)).isEqualTo(before);
        call(a, get("/auth/me")).andExpect(status().isOk());
    }

    @Test
    void needsALogin() throws Exception {
        mvc.perform(post("/auth/delete-account").contentType(MediaType.APPLICATION_JSON)
                .content("{\"password\": \"password123\"}"))
            .andExpect(status().isUnauthorized());
    }

    /* Every table with a user_id column is in AccountService's list, so a
       table added later can't be left behind (or block the delete). */
    @Test
    void everyTableWithAUserIdIsCovered() {
        List<String> tables = jdbc.queryForList(
            "select lower(table_name) from information_schema.columns "
                + "where lower(column_name) = 'user_id' and lower(table_schema) = 'public'", String.class);
        String all = String.join("\n", Arrays.asList(com.tsu2track.fitness_tracker.service.AccountService.DELETES));
        for (String table : tables) {
            assertThat(all).as(table).contains("delete from " + table + " where user_id = ?");
        }
    }

    // Rows owned by the user across every table with a user_id column.
    private long ownedRows(long userId) {
        long total = 0;
        for (String table : jdbc.queryForList(
                "select table_name from information_schema.columns "
                    + "where lower(column_name) = 'user_id' and lower(table_schema) = 'public'", String.class)) {
            total += jdbc.queryForObject("select count(*) from " + table + " where user_id = ?", Long.class, userId);
        }
        return total;
    }

    private long stepGoalRows(long userId) {
        return jdbc.queryForObject("select count(*) from step_goal_change where user_id = ?", Long.class, userId);
    }

    private long userId(String bearer) throws Exception {
        String json = call(bearer, get("/auth/me")).andReturn().getResponse().getContentAsString();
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

    private ResultActions call(String bearer, MockHttpServletRequestBuilder request) throws Exception {
        return send(bearer, request, null);
    }

    private ResultActions send(String bearer, MockHttpServletRequestBuilder request, String body) throws Exception {
        request.header("Authorization", bearer);
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(body);
        return mvc.perform(request);
    }

    private static long id(ResultActions result) throws Exception {
        String json = result.andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return ((Number) JsonPath.read(json, "$.id")).longValue();
    }
}
