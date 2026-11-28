package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;

import com.jayway.jsonpath.JsonPath;

/* Starts and finishes sent at the same moment (a double tap, two devices),
   over real HTTP so each runs on its own server thread and transaction
   (M8). Twelve starts make exactly one workout in progress, the rest 409
   with it (V26); eight finishes write each exercise's history snapshot
   once. The account is deleted afterwards (nothing is rolled back). */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class SessionRacesTest {

    private static final int STARTS = 12;
    private static final int FINISHES = 8;

    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;

    private final HttpClient http = HttpClient.newHttpClient();
    private final ExecutorService pool = Executors.newFixedThreadPool(STARTS);
    private String bearer;

    @BeforeEach
    void signUp() throws Exception {
        String json = send(null, "POST", "/auth/signup", "{\"email\": \"race-" + UUID.randomUUID()
            + "@example.com\", \"password\": \"password123\", \"inviteCode\": \"" + TestAuth.INVITE_CODE + "\"}").body();
        bearer = "Bearer " + JsonPath.read(json, "$.token");
    }

    @AfterEach
    void deleteAccount() throws Exception {
        pool.shutdownNow();
        assertThat(send(bearer, "POST", "/auth/delete-account", "{\"password\": \"password123\"}").statusCode())
            .isEqualTo(204);
    }

    @Test
    void parallelStartsMakeOneWorkoutInProgress() throws Exception {
        long upper = id(send(bearer, "POST", "/workouts", "{\"name\": \"Upper\"}").body());
        long lower = id(send(bearer, "POST", "/workouts", "{\"name\": \"Lower\"}").body());
        for (int round = 0; round < 3; round++) {
            List<HttpResponse<String>> answers = all(STARTS, i ->
                send(bearer, "POST", "/workouts/" + (i % 2 == 0 ? upper : lower) + "/sessions", "{}"));

            List<Long> open = jdbc.queryForList(
                "select s.id from session s join workout w on w.id = s.workout_id"
                    + " where w.id in (?, ?) and s.finished = false", Long.class, upper, lower);
            assertThat(open).hasSize(1);
            long winner = open.get(0);
            assertThat(answers).filteredOn(r -> r.statusCode() == 200).hasSize(1)
                .allSatisfy(r -> assertThat(id(r.body())).isEqualTo(winner));
            // Every other start is the usual 409 with the one in progress.
            assertThat(answers).filteredOn(r -> r.statusCode() == 409).hasSize(STARTS - 1)
                .allSatisfy(r -> assertThat(id(r.body())).isEqualTo(winner));

            assertThat(send(bearer, "DELETE", "/sessions/" + winner, null).statusCode()).isEqualTo(200);
        }
    }

    @Test
    void parallelFinishesSnapshotEachExerciseOnce() throws Exception {
        for (String body : Arrays.asList("{}", null)) {   // with a body, and without
            Workout w = workoutWithThreeExercises();
            List<HttpResponse<String>> answers = all(FINISHES, i ->
                send(bearer, "POST", "/sessions/" + w.session + "/finish", body));
            assertThat(answers).allSatisfy(r -> {
                assertThat(r.statusCode()).isEqualTo(200);
                assertThat((Boolean) JsonPath.read(r.body(), "$.finished")).isTrue();
            });
            assertThat(snapshots(w.session)).isEqualTo(3);
        }
    }

    @Test
    void parallelFinishesWithTodaysListSnapshotEachExerciseOnce() throws Exception {
        Workout w = workoutWithThreeExercises();
        String body = "{\"exerciseIds\": [" + w.exercises.get(2) + ", " + w.exercises.get(0) + "], \"updateWorkout\": true}";
        List<HttpResponse<String>> answers = all(FINISHES, i ->
            send(bearer, "POST", "/sessions/" + w.session + "/finish", body));
        assertThat(answers).allSatisfy(r -> assertThat(r.statusCode()).isEqualTo(200));
        assertThat(snapshots(w.session)).isEqualTo(2);
        assertThat(jdbc.queryForObject("select count(*) from workout_exercise where workout_id = ?",
            Long.class, w.id)).isEqualTo(2);
    }

    // ----- helpers -----

    private record Workout(long id, List<Long> exercises, long session) {}

    // A workout of three exercises, started, with a set of the first logged.
    private Workout workoutWithThreeExercises() throws Exception {
        long workout = id(send(bearer, "POST", "/workouts", "{\"name\": \"Full\"}").body());
        List<Long> exercises = new ArrayList<>();
        for (String name : List.of("Bench", "Row", "Squat")) {
            exercises.add(id(send(bearer, "POST", "/workouts/" + workout + "/exercises",
                "{\"name\": \"" + name + "\", \"category\": \"CHEST\"}").body()));
        }
        long session = id(send(bearer, "POST", "/workouts/" + workout + "/sessions", "{}").body());
        assertThat(send(bearer, "POST", "/sessions/" + session + "/sets?exerciseId=" + exercises.get(0),
            "{\"weight\": 10, \"reps\": 5}").statusCode()).isEqualTo(200);
        return new Workout(workout, exercises, session);
    }

    private long snapshots(long session) {
        return jdbc.queryForObject("select count(*) from session_exercise where session_id = ?", Long.class, session);
    }

    private interface Call {
        HttpResponse<String> run(int i) throws Exception;
    }

    // n calls let go at the same moment; their answers.
    private List<HttpResponse<String>> all(int n, Call call) throws Exception {
        CountDownLatch go = new CountDownLatch(1);
        List<Future<HttpResponse<String>>> futures = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            int index = i;
            Callable<HttpResponse<String>> task = () -> {
                go.await();
                return call.run(index);
            };
            futures.add(pool.submit(task));
        }
        go.countDown();
        List<HttpResponse<String>> answers = new ArrayList<>();
        for (Future<HttpResponse<String>> f : futures) answers.add(f.get());
        return answers;
    }

    private HttpResponse<String> send(String auth, String method, String path, String body) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
            .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
        if (body != null) request.header("Content-Type", "application/json");
        if (auth != null) request.header("Authorization", auth);
        return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private static long id(String json) {
        return ((Number) JsonPath.read(json, "$.id")).longValue();
    }
}
