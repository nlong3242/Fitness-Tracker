package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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

/* What the Workouts tab and the library show on each row: a workout's
   type (V21), when it was last finished and whether it's in progress;
   an exercise's equipment. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class WorkoutListWebTest {

    @Autowired MockMvc mvc;

    private String bearer;

    @BeforeEach
    void setUp() throws Exception {
        bearer = signup("list@example.com");
    }

    @Test
    void aNewWorkoutIsUncategorisedNeverDoneAndNotInProgress() throws Exception {
        String json = createWorkout("{\"name\": \"Push\"}");
        assertThat((String) JsonPath.read(json, "$.type")).isEqualTo("UNCATEGORISED");
        assertThat((Object) JsonPath.read(json, "$.lastDone")).isNull();
        assertThat((Boolean) JsonPath.read(json, "$.inProgress")).isFalse();
    }

    @Test
    void theTypeCanBeGivenAtCreateAndChangedLater() throws Exception {
        long id = idOf(createWorkout("{\"name\": \"Push\", \"type\": \"PUSH\"}"));
        assertThat((String) JsonPath.read(list(), "$[0].type")).isEqualTo("PUSH");
        String changed = mvc.perform(patch("/workouts/" + id).header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"type\": \"FULL_BODY\"}"))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat((String) JsonPath.read(changed, "$.type")).isEqualTo("FULL_BODY");
        assertThat((String) JsonPath.read(list(), "$[0].type")).isEqualTo("FULL_BODY");
    }

    @Test
    void anUnknownOrMissingTypeIsRefused() throws Exception {
        long id = idOf(createWorkout("{\"name\": \"Push\"}"));
        mvc.perform(patch("/workouts/" + id).header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"type\": \"SPACE\"}"))
            .andExpect(status().is4xxClientError());
        mvc.perform(patch("/workouts/" + id).header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content("{}"))
            .andExpect(status().isBadRequest());
    }

    @Test
    void someoneElsesWorkoutCannotBeChanged() throws Exception {
        long id = idOf(createWorkout("{\"name\": \"Push\"}"));
        String stranger = signup("stranger@example.com");
        mvc.perform(patch("/workouts/" + id).header("Authorization", stranger)
                .contentType(MediaType.APPLICATION_JSON).content("{\"type\": \"PUSH\"}"))
            .andExpect(status().isNotFound());
    }

    @Test
    void showsTheLastFinishedDateAndTheOneInProgress() throws Exception {
        long done = idOf(createWorkout("{\"name\": \"Done\"}"));
        long open = idOf(createWorkout("{\"name\": \"Open\"}"));
        long sessionId = idOf(start(done));
        mvc.perform(post("/sessions/" + sessionId + "/finish").header("Authorization", bearer))
            .andExpect(status().isOk());
        String finishedDate = JsonPath.read(mvc.perform(get("/sessions/" + sessionId).header("Authorization", bearer))
            .andReturn().getResponse().getContentAsString(), "$.date");
        start(open);

        String json = list();
        assertThat(JsonPath.<List<String>>read(json, "$[?(@.name == 'Done')].lastDone")).containsExactly(finishedDate);
        assertThat(JsonPath.<List<Boolean>>read(json, "$[?(@.name == 'Done')].inProgress")).containsExactly(false);
        assertThat(JsonPath.<List<Object>>read(json, "$[?(@.name == 'Open')].lastDone")).containsExactly((Object) null);
        assertThat(JsonPath.<List<Boolean>>read(json, "$[?(@.name == 'Open')].inProgress")).containsExactly(true);
    }

    @Test
    void theLibraryListCarriesEquipment() throws Exception {
        mvc.perform(post("/exercises").header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\": \"Aaa Custom Press\", \"category\": \"CHEST\", \"equipment\": \"Barbell\"}"))
            .andExpect(status().isOk());
        String all = mvc.perform(get("/exercises").header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(JsonPath.<List<String>>read(all, "$[?(@.name == 'Aaa Custom Press')].equipment")).containsExactly("Barbell");
    }

    // The library's Muscle and Sides filters read these from the list.
    @Test
    void theLibraryListCarriesMusclesAndSides() throws Exception {
        mvc.perform(post("/exercises").header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\": \"Aaa One Arm Row\", \"category\": \"BACK\", \"primaryMuscleGroups\": \"Lats\", \"secondaryMuscleGroups\": \"Biceps, Traps\", \"unilateral\": true}"))
            .andExpect(status().isOk());
        mvc.perform(post("/exercises").header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\": \"Aaa Plain Row\", \"category\": \"BACK\"}"))
            .andExpect(status().isOk());
        String all = mvc.perform(get("/exercises").header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(JsonPath.<List<String>>read(all, "$[?(@.name == 'Aaa One Arm Row')].muscles")).containsExactly("Lats");
        assertThat(JsonPath.<List<String>>read(all, "$[?(@.name == 'Aaa One Arm Row')].secondaryMuscles")).containsExactly("Biceps, Traps");
        assertThat(JsonPath.<List<Boolean>>read(all, "$[?(@.name == 'Aaa One Arm Row')].unilateral")).containsExactly(true);
        assertThat(JsonPath.<List<Boolean>>read(all, "$[?(@.name == 'Aaa Plain Row')].unilateral")).containsExactly(false);
        // A built-in one-arm exercise is one side; its muscles come with it.
        assertThat(JsonPath.<List<Boolean>>read(all, "$[?(@.name == 'One-Arm Dumbbell Row')].unilateral")).containsExactly(true);
        assertThat(JsonPath.<List<String>>read(all, "$[?(@.name == 'One-Arm Dumbbell Row')].muscles")).containsExactly("Lats");
        assertThat(JsonPath.<List<String>>read(all, "$[?(@.name == 'One-Arm Dumbbell Row')].secondaryMuscles")).containsExactly("Traps, Biceps");
        assertThat(JsonPath.<List<String>>read(all, "$[?(@.muscles =~ /.*(Middle|Lower) back.*/)].name")).isEmpty();
    }

    // Primary and secondary muscle groups (V25): each a list, set, changed and cleared on their own.
    @Test
    void primaryAndSecondaryMusclesAreKeptApart() throws Exception {
        String made = mvc.perform(post("/exercises").header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\": \"Aaa Squat\", \"category\": \"LEGS\", \"primaryMuscleGroups\": \"Quadriceps, Glutes\", \"secondaryMuscleGroups\": \"Hamstrings, Erectors\"}"))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        long id = idOf(made);
        assertThat((String) JsonPath.read(made, "$.primaryMuscleGroups")).isEqualTo("Quadriceps, Glutes");
        assertThat((String) JsonPath.read(made, "$.secondaryMuscleGroups")).isEqualTo("Hamstrings, Erectors");

        String changed = mvc.perform(put("/exercises/" + id).header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\": \"Aaa Squat\", \"category\": \"LEGS\", \"primaryMuscleGroups\": \"Quadriceps\", \"secondaryMuscleGroups\": \"Glutes\"}"))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat((String) JsonPath.read(changed, "$.primaryMuscleGroups")).isEqualTo("Quadriceps");
        assertThat((String) JsonPath.read(changed, "$.secondaryMuscleGroups")).isEqualTo("Glutes");

        String cleared = mvc.perform(put("/exercises/" + id).header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\": \"Aaa Squat\", \"category\": \"LEGS\", \"primaryMuscleGroups\": \"Quadriceps\"}"))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat((Object) JsonPath.read(cleared, "$.secondaryMuscleGroups")).isNull();
    }

    // ----- helpers -----

    private String list() throws Exception {
        return mvc.perform(get("/workouts").header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private String start(long workoutId) throws Exception {
        return mvc.perform(post("/workouts/" + workoutId + "/sessions").header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private String createWorkout(String body) throws Exception {
        return mvc.perform(post("/workouts").header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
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
