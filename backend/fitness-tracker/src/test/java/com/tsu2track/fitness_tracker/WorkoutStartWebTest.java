package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/* GET /workouts/{id}/start-data: what the live workout page needs to open,
   in one request (WorkoutStartController): the workout's exercises, today's
   list, last time's sets, where the others were last done, and when
   resuming the sets already logged. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class WorkoutStartWebTest {

    @Autowired MockMvc mvc;

    private String bearer;
    private long upper;
    private long other;
    private long bench;
    private long row;
    private long curl;

    @BeforeEach
    void setUp() throws Exception {
        bearer = TestApi.signup(mvc, "start-data@example.com");
        upper = TestApi.id(TestApi.send(mvc, bearer, post("/workouts"), "{\"name\": \"Upper\"}"));
        other = TestApi.id(TestApi.send(mvc, bearer, post("/workouts"), "{\"name\": \"Arms\"}"));
        bench = TestApi.id(TestApi.send(mvc, bearer, post("/workouts/" + upper + "/exercises"), "{\"name\": \"Bench\", \"category\": \"CHEST\"}"));
        row = TestApi.id(TestApi.send(mvc, bearer, post("/workouts/" + upper + "/exercises"), "{\"name\": \"Row\", \"category\": \"BACK\"}"));
        curl = TestApi.id(TestApi.send(mvc, bearer, post("/workouts/" + other + "/exercises"), "{\"name\": \"Curl\", \"category\": \"ARMS\"}"));
        // Bench done in Upper; Row never anywhere; Curl only in Arms.
        done(upper, bench, 80);
        done(other, curl, 15);
    }

    @Test
    void theWorkoutsListWithLastTimesSetsAndWhereTheOthersWereDone() throws Exception {
        String json = start(upper, "");

        assertThat(ids(json, "$.workoutExercises[*].id")).containsExactly(bench, row);
        assertThat(ids(json, "$.exercises[*].id")).containsExactly(bench, row);
        List<Number> benchWeights = JsonPath.read(json, "$.lastSets." + bench + "[*].weight");
        assertThat(benchWeights).extracting(Number::doubleValue).containsExactly(80.0);
        List<Object> rowSets = JsonPath.read(json, "$.lastSets." + row);
        assertThat(rowSets).isEmpty();
        // Bench has last time's sets here, so no lastDone; Row was never done.
        assertThat((Object) JsonPath.read(json, "$.lastDone")).asString().doesNotContain("\"" + bench + "\"");
        assertThat((Object) JsonPath.read(json, "$.lastDone." + row)).isNull();
        assertThat((List<?>) JsonPath.read(json, "$.sessionSets")).isEmpty();
    }

    @Test
    void todaysListWithAnAddedExerciseDoneElsewhereAndAGoneOneLeftOut() throws Exception {
        String json = start(upper, "?ids=" + row + "," + curl + ",999999");

        assertThat(ids(json, "$.workoutExercises[*].id")).containsExactly(bench, row);
        assertThat(ids(json, "$.exercises[*].id")).containsExactly(row, curl);
        assertThat((String) JsonPath.read(json, "$.lastDone." + curl + ".workoutName")).isEqualTo("Arms");
        List<Number> curlWeights = JsonPath.read(json, "$.lastDone." + curl + ".sets[*].weight");
        assertThat(curlWeights).extracting(Number::doubleValue).containsExactly(15.0);
    }

    @Test
    void aDeletedExerciseAddedTodayStillGetsItsLastTime() throws Exception {
        mvc.perform(delete("/exercises/" + curl)
                .header("Authorization", bearer))
            .andExpect(status().is2xxSuccessful());

        String json = start(upper, "?ids=" + bench + "," + curl);

        assertThat(ids(json, "$.exercises[*].id")).containsExactly(bench, curl);
        assertThat((String) JsonPath.read(json, "$.lastDone." + curl + ".workoutName")).isEqualTo("Arms");
    }

    @Test
    void anotherAccountsSessionAsTheAnchorIsNotFound() throws Exception {
        String theirs = TestApi.signup(mvc, "start-data-anchor@example.com");
        long theirWorkout = TestApi.id(TestApi.send(mvc, theirs, post("/workouts"), "{\"name\": \"Theirs\"}"));
        long theirSession = TestApi.id(TestApi.send(mvc, theirs, post("/workouts/" + theirWorkout + "/sessions"), "{}"));

        mvc.perform(get("/workouts/" + upper + "/start-data?beforeSessionId=" + theirSession).header("Authorization", bearer))
            .andExpect(status().isNotFound());
    }

    @Test
    void resumingTheSetsAlreadyLoggedAndLastTimeBeforeThisSession() throws Exception {
        long session = TestApi.id(TestApi.send(mvc, bearer, post("/workouts/" + upper + "/sessions"), "{}"));
        TestApi.send(mvc, bearer, post("/sessions/" + session + "/sets?exerciseId=" + bench), "{\"weight\": 90, \"reps\": 3}");

        String json = start(upper, "?beforeSessionId=" + session);

        List<Number> logged = JsonPath.read(json, "$.sessionSets[*].weight");
        assertThat(logged).extracting(Number::doubleValue).containsExactly(90.0);
        List<Number> last = JsonPath.read(json, "$.lastSets." + bench + "[*].weight");
        assertThat(last).extracting(Number::doubleValue).containsExactly(80.0);
    }

    @Test
    void anotherAccountsWorkoutIsNotFound() throws Exception {
        String theirs = TestApi.signup(mvc, "start-data-other@example.com");
        mvc.perform(get("/workouts/" + upper + "/start-data").header("Authorization", theirs))
            .andExpect(status().isNotFound());
    }

    // --- helpers ---

    private void done(long workout, long exercise, double weight) throws Exception {
        long session = TestApi.id(TestApi.send(mvc, bearer, post("/workouts/" + workout + "/sessions"), "{}"));
        TestApi.send(mvc, bearer, post("/sessions/" + session + "/sets?exerciseId=" + exercise), "{\"weight\": " + weight + ", \"reps\": 5}");
        TestApi.send(mvc, bearer, post("/sessions/" + session + "/finish"), "{}");
    }

    private String start(long workout, String query) throws Exception {
        return mvc.perform(get("/workouts/" + workout + "/start-data" + query).header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private static List<Long> ids(String json, String path) {
        List<Number> found = JsonPath.read(json, path);
        return found.stream().map(Number::longValue).toList();
    }
}
