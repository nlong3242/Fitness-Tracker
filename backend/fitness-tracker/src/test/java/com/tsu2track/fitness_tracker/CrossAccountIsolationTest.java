package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;
import com.tsu2track.fitness_tracker.service.VideoStorage;

/* The isolation guard (2-02): many repository methods aren't scoped to an
   account and rely on their caller checking first, so every endpoint is
   tried here with another account's ids. Account A makes one of
   everything; account B, with data of its own, then reads, changes and
   deletes with A's ids (about a hundred calls), and finally deletes its
   own account. Every one must be refused or touch only B's rows, nothing
   B is sent may carry A's data, and A's reads must come back exactly as
   before. A new endpoint belongs here too. Full stack, on H2 and (with
   -Ppostgres) Postgres. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class CrossAccountIsolationTest {

    /* Sessions are dated by the server's real date (the phone's may be a
       day off at most), so the week this test looks at is the real one:
       every date below is written for the week of Monday 2026-11-23 and
       moved by whole weeks to today's (d()), so weekdays stay put. */
    private static final LocalDate REAL_MONDAY = LocalDate.now().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
    private static final long WEEKS_ON = ChronoUnit.WEEKS.between(LocalDate.of(2026, 11, 23), REAL_MONDAY);
    private static final String TODAY = LocalDate.now().toString();
    private static final String WEEK_START = REAL_MONDAY.toString();

    private static String d(String date) {
        return LocalDate.parse(date).plusWeeks(WEEKS_ON).toString();
    }
    private static final String PASSWORD = "password123";
    private static final String EMAIL_A = "iso-a@example.com";
    private static final String EMAIL_B = "iso-b@example.com";

    @Autowired MockMvc mvc;
    @Autowired jakarta.persistence.EntityManager em;

    // Set video backup on, with R2 stood in for, so its routes answer
    // (without keys they're all 503) and are probed like the rest.
    @TestBean VideoStorage storage;
    static VideoStorage storage() { return new FakeVideoStorage(); }

    private record Answer(int status, String body) {
        Object json(String path) { return JsonPath.read(body, path); }
        @Override public String toString() { return status + " " + body; }
    }

    private final List<String> failures = new ArrayList<>();
    private final List<String> seenByB = new ArrayList<>();
    private String tB;

    @Test
    void anotherAccountCanNeitherSeeNorChangeAnything() throws Exception {
        // ---------- A makes one of everything ----------
        String tA = token(must(call(null, "POST", "/auth/signup", signupBody(EMAIL_A))));
        tB = token(must(call(null, "POST", "/auth/signup", signupBody(EMAIL_B))));
        long meA = num(must(call(tA, "GET", "/auth/me", null)).json("$.id"));
        long meB = num(must(call(tB, "GET", "/auth/me", null)).json("$.id"));

        must(call(tA, "PUT", "/profile?weekStart=" + WEEK_START,
            "{\"name\": \"A-SECRET-NAME\", \"birthDate\": \"1990-01-01\", \"heightCm\": 180, \"weeklyGoal\": 3}"));
        must(call(tA, "PUT", "/profile/rest-seconds", "{\"seconds\": 123}"));
        must(call(tA, "PUT", "/profile/workout-timer", "{\"show\": false}"));
        must(call(tA, "PUT", "/profile/rest-timer", "{\"on\": false}"));
        must(call(tA, "PUT", "/profile/step-goal", "{\"steps\": 13500}"));
        must(call(tA, "PUT", "/bodyweight/" + d("2026-01-10") + "", "{\"weightKg\": 77.7}"));
        long wa = id(call(tA, "POST", "/workouts", "{\"name\": \"A-SECRET-WORKOUT\"}"));
        long wa2 = id(call(tA, "POST", "/workouts", "{\"name\": \"A-SECRET-WORKOUT-2\"}"));
        long ea = id(call(tA, "POST", "/exercises",
            "{\"name\": \"A-SECRET-EX\", \"category\": \"CHEST\", \"notes\": \"A-SECRET-NOTE-CUSTOM\"}"));
        long ea2 = id(call(tA, "POST", "/workouts/" + wa + "/exercises", "{\"name\": \"A-SECRET-EX2\", \"category\": \"CHEST\"}"));
        Answer library = must(call(tA, "GET", "/exercises", null));
        List<Number> builtIns = JsonPath.read(library.body(),
            "$[?(@.builtIn == true && @.logType == 'WEIGHT_REPS' && @.unilateral == false)].id");
        long bi = builtIns.get(0).longValue(), bi2 = builtIns.get(1).longValue(), bi3 = builtIns.get(2).longValue();
        List<Number> allBuiltIns = JsonPath.read(library.body(), "$[?(@.builtIn == true)].id");
        must(call(tA, "POST", "/workouts/" + wa + "/exercises/" + bi + "/link", null));
        must(call(tA, "POST", "/workouts/" + wa + "/exercises/" + ea + "/link", null));
        must(call(tA, "PUT", "/exercises/" + bi + "/note", "{\"content\": \"A-SECRET-NOTE-BUILTIN\"}"));
        long sa = id(call(tA, "POST", "/workouts/" + wa + "/sessions", "{}"));
        long setA1 = id(call(tA, "POST", "/sessions/" + sa + "/sets?exerciseId=" + bi, "{\"weight\": 100, \"reps\": 5}"));
        long setA2 = id(call(tA, "POST", "/sessions/" + sa + "/sets?exerciseId=" + ea2, "{\"weight\": 60, \"reps\": 8}"));
        must(call(tA, "POST", "/sessions/" + sa + "/finish", "{}"));
        must(call(tA, "PUT", "/workouts/" + wa + "/repeat?today=" + TODAY, "{\"weekdays\": 1, \"startDate\": \"" + d("2026-12-07") + "\"}"));
        long swa = id(call(tA, "POST", "/scheduled-workouts",
            "{\"date\": \"" + d("2026-12-15") + "\", \"workoutId\": " + wa + ", \"notes\": \"A-SECRET-PLAN\"}"));
        long swa2 = id(call(tA, "POST", "/scheduled-workouts", "{\"date\": \"" + d("2026-12-16") + "\", \"workoutId\": " + wa2 + "}"));
        long sa2 = id(call(tA, "POST", "/workouts/" + wa + "/sessions", "{}"));
        long setA3 = id(call(tA, "POST", "/sessions/" + sa2 + "/sets?exerciseId=" + ea2, "{\"weight\": 61, \"reps\": 8}"));
        // A backs up a video of set A1, and has a link waiting for set A2.
        Answer linkA = must(call(tA, "POST", "/sets/" + setA1 + "/video/upload-url", "{\"bytes\": 1000, \"durationSeconds\": 30}"));
        long uploadA = num(linkA.json("$.uploadId"));
        ((FakeVideoStorage) storage).put(FakeVideoStorage.keyOf((String) linkA.json("$.url")), 1000);
        must(call(tA, "POST", "/sets/" + setA1 + "/video/complete", "{\"uploadId\": " + uploadA + "}"));
        long uploadA2 = num(must(call(tA, "POST", "/sets/" + setA2 + "/video/upload-url",
            "{\"bytes\": 2000, \"durationSeconds\": 30}")).json("$.uploadId"));

        // ---------- what A sees, before ----------
        List<String> aReads = List.of(
            "/auth/me", "/workouts", "/exercises", "/exercises/" + ea, "/exercises/" + ea2, "/exercises/" + bi,
            "/workouts/" + wa + "/exercises", "/workouts/" + wa + "/sessions?size=100", "/workouts/" + wa + "/history/count",
            "/sessions/" + sa, "/sessions/" + sa + "/sets", "/sessions/" + sa + "/exercises", "/sessions/" + sa2,
            "/sessions/" + sa2 + "/sets", "/sessions/unfinished", "/workouts/" + wa + "/repeat?today=" + TODAY,
            "/scheduled-workouts?from=" + d("2026-01-01") + "&to=" + d("2027-01-31") + "", "/bodyweight", "/bodyweight/summary?today=" + TODAY,
            "/profile", "/profile/step-goals", "/exercises/" + bi + "/history", "/exercises/" + ea2 + "/history",
            "/exercises/" + bi + "/history/count", "/exercises/" + bi + "/last-done",
            "/workouts/" + wa + "/exercises/" + bi + "/last-sets",
            "/sessions/overview?weekStart=" + WEEK_START + "&today=" + TODAY, "/sessions/week?weekStart=" + WEEK_START,
            "/set-videos");
        Map<String, String> before = snapshot(tA, aReads);
        String builtInBefore = call(tB, "GET", "/exercises/" + bi, null).body();

        // ---------- B's own data ----------
        must(call(tB, "PUT", "/profile?weekStart=" + WEEK_START, "{\"name\": \"B\", \"weeklyGoal\": 2}"));
        long wb = id(call(tB, "POST", "/workouts", "{\"name\": \"B-W\"}"));
        long eb = id(call(tB, "POST", "/workouts/" + wb + "/exercises", "{\"name\": \"B-EX\", \"category\": \"CHEST\"}"));
        must(call(tB, "POST", "/workouts/" + wb + "/exercises/" + bi + "/link", null));
        long sb = id(call(tB, "POST", "/workouts/" + wb + "/sessions", "{}"));
        must(call(tB, "POST", "/sessions/" + sb + "/sets?exerciseId=" + bi, "{\"weight\": 40, \"reps\": 5}"));
        must(call(tB, "POST", "/sessions/" + sb + "/finish", "{}"));
        long swb = id(call(tB, "POST", "/scheduled-workouts", "{\"date\": \"" + d("2026-12-20") + "\", \"workoutId\": " + wb + "}"));

        // ---------- B reads A's ids ----------
        deny("read A custom exercise", "GET", "/exercises/" + ea);
        deny("read A exercise history", "GET", "/exercises/" + ea + "/history");
        deny("read A exercise history count", "GET", "/exercises/" + ea + "/history/count");
        deny("read A exercise last-done", "GET", "/exercises/" + ea2 + "/last-done");
        deny("read A workout exercises", "GET", "/workouts/" + wa + "/exercises");
        deny("read A workout sessions", "GET", "/workouts/" + wa + "/sessions");
        deny("read A workout history count", "GET", "/workouts/" + wa + "/history/count");
        deny("read A repeat", "GET", "/workouts/" + wa + "/repeat");
        deny("read A session", "GET", "/sessions/" + sa);
        deny("read A open session", "GET", "/sessions/" + sa2);
        deny("read A session sets", "GET", "/sessions/" + sa + "/sets");
        deny("read A session exercises", "GET", "/sessions/" + sa + "/exercises");
        deny("prev totals A/A", "GET", "/workouts/" + wa + "/sessions/" + sa2 + "/previous-totals");
        deny("prev totals B workout / A session", "GET", "/workouts/" + wb + "/sessions/" + sa2 + "/previous-totals");
        deny("prev totals A workout / B session", "GET", "/workouts/" + wa + "/sessions/" + sb + "/previous-totals");
        deny("last-sets A workout / A ex", "GET", "/workouts/" + wa + "/exercises/" + ea2 + "/last-sets");
        deny("last-sets A workout / builtin", "GET", "/workouts/" + wa + "/exercises/" + bi + "/last-sets");
        deny("last-sets B workout / A ex", "GET", "/workouts/" + wb + "/exercises/" + ea2 + "/last-sets");
        deny("last-sets B workout / builtin / before A session", "GET",
            "/workouts/" + wb + "/exercises/" + bi + "/last-sets?beforeSessionId=" + sa2);
        deny("last-done builtin before A session", "GET", "/exercises/" + bi + "/last-done?beforeSessionId=" + sa2);
        deny("start-data A workout", "GET", "/workouts/" + wa + "/start-data");
        deny("start-data A workout / A ids", "GET", "/workouts/" + wa + "/start-data?ids=" + ea + "," + ea2 + "," + bi);
        deny("start-data A workout / before A session", "GET", "/workouts/" + wa + "/start-data?beforeSessionId=" + sa2);
        deny("start-data B workout / before A session", "GET", "/workouts/" + wb + "/start-data?beforeSessionId=" + sa2);
        deny("start-data B workout / builtin / before A session", "GET",
            "/workouts/" + wb + "/start-data?ids=" + bi + "&beforeSessionId=" + sa);

        // ---------- set videos, set checks and last time's videos (Refactor Plan 2, S1-07) ----------
        String video = "{\"bytes\": 1000, \"durationSeconds\": 30}";
        notFound("upload link for A set", "POST", "/sets/" + setA1 + "/video/upload-url", video);
        notFound("upload link for A open set", "POST", "/sets/" + setA3 + "/video/upload-url", video);
        notFound("complete A upload on A set", "POST", "/sets/" + setA2 + "/video/complete", "{\"uploadId\": " + uploadA2 + "}");
        notFound("download link for A video", "GET", "/sets/" + setA1 + "/video/download-url", null);
        deny("delete A video", "DELETE", "/sets/" + setA1 + "/video", null);
        own("B backed-up videos: none of A", "GET", "/set-videos", null,
            r -> r.status() == 200 && ((List<?>) r.json("$.videos")).isEmpty() && num(r.json("$.totalBytes")) == 0);
        own("A sets read as gone", "POST", "/sets/existing", "{\"ids\": [" + setA1 + ", " + setA2 + ", " + setA3 + "]}",
            r -> r.status() == 200 && ((List<?>) r.json("$.ids")).isEmpty());
        own("last videos of A workout", "POST", "/workouts/" + wa + "/last-videos",
            "{\"exerciseIds\": [" + bi + ", " + ea2 + "], \"setIds\": [" + setA1 + ", " + setA2 + "]}",
            r -> r.status() == 200 && ((java.util.Map<?, ?>) r.json("$.videos")).isEmpty());
        own("last videos: B workout, A sets", "POST", "/workouts/" + wb + "/last-videos",
            "{\"exerciseIds\": [" + bi + "], \"setIds\": [" + setA1 + ", " + setA2 + "]}",
            r -> r.status() == 200 && ((java.util.Map<?, ?>) r.json("$.videos")).isEmpty());
        own("last videos: B workout, before A session", "POST", "/workouts/" + wb + "/last-videos",
            "{\"exerciseIds\": [" + bi + "], \"setIds\": [" + setA1 + "], \"beforeSessionId\": " + sa2 + "}",
            r -> r.status() == 200 && ((java.util.Map<?, ?>) r.json("$.videos")).isEmpty());

        // ---------- B's own views show only B's ----------
        own("last-done builtin: B's only", "GET", "/exercises/" + bi + "/last-done", null,
            r -> r.status() == 200 && num(r.json("$.sessionId")) == sb && !r.body().contains("100.0"));
        // A's exercises among the ids are left out; the built-in's last
        // time is B's own.
        own("start-data B workout w/ A ids: B's only", "GET",
            "/workouts/" + wb + "/start-data?ids=" + ea + "," + ea2 + "," + bi, null,
            r -> r.status() == 200 && ((List<?>) r.json("$.exercises")).size() == 1
                && num(r.json("$.exercises[0].id")) == bi
                && num(r.json("$.lastSets['" + bi + "'][0].weight")) == 40
                && ((List<?>) r.json("$.sessionSets")).isEmpty() && !r.body().contains("100.0"));
        own("history builtin: B's only", "GET", "/exercises/" + bi + "/history", null,
            r -> r.status() == 200 && ((List<?>) r.json("$.sessions")).size() == 1
                && num(r.json("$.sessions[0].sessionId")) == sb);
        own("history count builtin: B's only", "GET", "/exercises/" + bi + "/history/count", null,
            r -> r.status() == 200 && num(r.json("$.sets")) == 1 && num(r.json("$.sessions")) == 1);
        own("builtin as B: no A note", "GET", "/exercises/" + bi, null,
            r -> r.status() == 200 && r.json("$.notes") == null);
        own("library as B", "GET", "/exercises", null,
            r -> ((List<?>) JsonPath.read(r.body(), "$[?(@.id == " + ea + " || @.id == " + ea2 + ")]")).isEmpty());
        own("workouts as B", "GET", "/workouts", null,
            r -> ((List<?>) r.json("$")).size() == 1 && num(r.json("$[0].id")) == wb);
        own("calendar as B", "GET", "/scheduled-workouts?from=" + d("2026-01-01") + "&to=" + d("2027-01-31") + "", null,
            r -> ((List<?>) JsonPath.read(r.body(), "$[?(@.workoutId != " + wb + ")]")).isEmpty());
        own("calendar by-date A day", "GET", "/scheduled-workouts/by-date/" + d("2026-12-15") + "", null, r -> r.body().equals("[]"));
        own("calendar by-date A repeat day", "GET", "/scheduled-workouts/by-date/" + d("2026-12-07") + "", null, r -> r.body().equals("[]"));
        own("overview as B", "GET", "/sessions/overview?weekStart=" + WEEK_START + "&today=" + TODAY, null,
            r -> num(r.json("$.sessionsThisWeek")) == 1 && num(r.json("$.lastSession.id")) == sb
                && (r.json("$.nextPlanned") == null || num(r.json("$.nextPlanned.workoutId")) == wb));
        own("week as B", "GET", "/sessions/week?weekStart=" + WEEK_START, null,
            r -> !r.body().contains("\"sessionId\":" + sa + ","));
        own("unfinished as B", "GET", "/sessions/unfinished", null, r -> r.status() == 204);
        own("bodyweight as B", "GET", "/bodyweight", null, r -> r.body().equals("[]"));
        own("bodyweight summary as B", "GET", "/bodyweight/summary?today=" + TODAY, null, r -> r.json("$.latest") == null);
        own("me as B", "GET", "/auth/me", null, r -> num(r.json("$.id")) == meB && EMAIL_B.equals(r.json("$.email")));

        // ---------- B changes with A's ids ----------
        String hacked = "{\"name\": \"HACKED\", \"category\": \"CHEST\"}";
        deny("update A exercise", "PUT", "/exercises/" + ea, hacked);
        deny("update A exercise via B workout", "PUT", "/workouts/" + wb + "/exercises/" + ea, hacked);
        deny("update A exercise via A workout", "PUT", "/workouts/" + wa + "/exercises/" + ea2,
            "{\"name\": \"HACKED\", \"category\": \"CHEST\", \"logType\": \"REPS\"}");
        deny("update builtin", "PUT", "/exercises/" + bi, "{\"name\": \"HACKED\", \"category\": \"CHEST\", \"logType\": \"REPS\"}");
        deny("note on A exercise", "PUT", "/exercises/" + ea + "/note", "{\"content\": \"HACKED\"}");
        deny("copy A exercise", "POST", "/exercises/" + ea + "/copy", null);
        notFound("delete A exercise", "DELETE", "/exercises/" + ea, null);
        deny("reset A exercise history", "DELETE", "/exercises/" + ea2 + "/history", null);
        deny("create+link into A workout", "POST", "/workouts/" + wa + "/exercises", hacked);
        deny("link builtin into A workout", "POST", "/workouts/" + wa + "/exercises/" + bi2 + "/link", null);
        deny("link A ex into B workout", "POST", "/workouts/" + wb + "/exercises/" + ea + "/link", null);
        deny("unlink from A workout", "DELETE", "/workouts/" + wa + "/exercises/" + ea2, null);
        deny("replace in A workout", "PUT", "/workouts/" + wa + "/exercises/" + ea2 + "/replace/" + bi2, null);
        deny("replace B workout ex with A ex", "PUT", "/workouts/" + wb + "/exercises/" + eb + "/replace/" + ea, null);
        deny("reorder A workout", "PATCH", "/workouts/" + wa + "/exercises/order",
            "{\"orderedExerciseIds\": [" + ea + ", " + bi + ", " + ea2 + "]}");
        deny("patch A workout type", "PATCH", "/workouts/" + wa, "{\"type\": \"PUSH\"}");
        deny("delete A workout", "DELETE", "/workouts/" + wa, null);
        deny("delete A workout 2", "DELETE", "/workouts/" + wa2, null);
        own("profile as B", "GET", "/profile", null, r -> r.status() == 200 && "B".equals(r.json("$.name")));
        own("B rest-seconds", "PUT", "/profile/rest-seconds", "{\"seconds\": 300}", r -> r.status() == 200);
        own("B workout-timer", "PUT", "/profile/workout-timer", "{\"show\": true}", r -> r.status() == 200);
        own("B rest-timer", "PUT", "/profile/rest-timer", "{\"on\": true}", r -> r.status() == 200);
        own("B step goals, none yet", "GET", "/profile/step-goals", null,
            r -> r.status() == 200 && r.body().equals("[]"));
        own("B step goal", "PUT", "/profile/step-goal", "{\"steps\": 4000}",
            r -> r.status() == 200 && num(r.json("$.stepGoal")) == 4000 && "B".equals(r.json("$.name")));
        own("B step goals, its own", "GET", "/profile/step-goals", null,
            r -> r.status() == 200 && ((List<?>) r.json("$")).size() == 1 && num(r.json("$[0].steps")) == 4000);
        own("mass-assign step goal", "PUT", "/profile/step-goal",
            "{\"steps\": 4500, \"userId\": " + meA + ", \"id\": 1}",
            r -> r.status() == 200 && num(r.json("$.stepGoal")) == 4500);
        own("B weekly goal", "PUT", "/profile?weekStart=" + WEEK_START, "{\"name\": \"B\", \"weeklyGoal\": 7}",
            r -> r.status() == 200);
        deny("set A repeat", "PUT", "/workouts/" + wa + "/repeat?today=" + TODAY, "{\"everyDays\": 2}");
        deny("stop A repeat", "DELETE", "/workouts/" + wa + "/repeat?today=" + TODAY, null);
        deny("reset A workout history", "DELETE", "/workouts/" + wa + "/history", null);
        deny("set A workout exercise-list", "PUT", "/workouts/" + wa + "/exercise-list", "{\"exerciseIds\": [" + bi2 + "]}");
        deny("set B workout list to A exercises", "PUT", "/workouts/" + wb + "/exercise-list",
            "{\"exerciseIds\": [" + ea + ", " + ea2 + "]}");
        notFound("start session on A workout", "POST", "/workouts/" + wa + "/sessions", "{}");
        Answer started = own("start B session with A plan id", "POST", "/workouts/" + wb + "/sessions",
            "{\"scheduledWorkoutId\": " + swa + "}", r -> r.status() == 200 && r.json("$.scheduledWorkoutId") == null);
        long sb2 = num(started.json("$.id"));
        notFound("add set to A finished session", "POST", "/sessions/" + sa + "/sets?exerciseId=" + bi, "{\"weight\": 1, \"reps\": 1}");
        notFound("add set to A open session", "POST", "/sessions/" + sa2 + "/sets?exerciseId=" + ea2, "{\"weight\": 1, \"reps\": 1}");
        notFound("add set in B session with A exercise", "POST", "/sessions/" + sb2 + "/sets?exerciseId=" + ea2,
            "{\"weight\": 1, \"reps\": 1}");
        own("mass-assign set id/session", "POST", "/sessions/" + sb2 + "/sets?exerciseId=" + eb,
            "{\"weight\": 2, \"reps\": 2, \"id\": " + setA1 + ", \"sessionId\": " + sa + ", \"session\": {\"id\": " + sa + "}}",
            r -> r.status() == 200 && num(r.json("$.id")) != setA1 && num(r.json("$.sessionId")) == sb2);
        notFound("update A set", "PUT", "/sets/" + setA1, "{\"weight\": 999, \"reps\": 1}");
        notFound("update A open set", "PUT", "/sets/" + setA3, "{\"weight\": 999, \"reps\": 1}");
        notFound("delete A set", "DELETE", "/sets/" + setA2, null);
        deny("finish A open session", "POST", "/sessions/" + sa2 + "/finish", "{}");
        deny("finish A open session w/ list", "POST", "/sessions/" + sa2 + "/finish",
            "{\"exerciseIds\": [" + bi + "], \"updateWorkout\": true}");
        deny("add exercises to A session", "POST", "/sessions/" + sa + "/exercises", "{\"exerciseIds\": [" + bi2 + "]}");
        deny("remove exercise from A session", "DELETE", "/sessions/" + sa + "/exercises/" + bi, null);
        deny("replace exercise in A session", "PUT", "/sessions/" + sa + "/exercises/" + bi + "/replace/" + bi2, null);
        deny("remove-if-empty A session", "POST", "/sessions/" + sa + "/remove-if-empty", null);
        deny("delete A session", "DELETE", "/sessions/" + sa, null);
        deny("delete A open session", "DELETE", "/sessions/" + sa2, null);
        deny("schedule on A workout", "POST", "/scheduled-workouts", "{\"date\": \"" + d("2026-12-21") + "\", \"workoutId\": " + wa + "}");
        deny("schedule B workout w/ A session", "POST", "/scheduled-workouts",
            "{\"date\": \"" + d("2026-12-22") + "\", \"workoutId\": " + wb + ", \"sessionId\": " + sa + ", \"status\": \"COMPLETED\"}");
        deny("schedule B workout on A repeat day", "POST", "/scheduled-workouts",
            "{\"date\": \"" + d("2026-12-07") + "\", \"workoutId\": " + wb + ", \"repeatDate\": \"" + d("2026-12-07") + "\"}");
        deny("patch A plan", "PATCH", "/scheduled-workouts/" + swa, "{\"notes\": \"HACKED\", \"status\": \"SKIPPED\"}");
        deny("patch B plan w/ A session", "PATCH", "/scheduled-workouts/" + swb, "{\"sessionId\": " + sa + "}");
        deny("delete A plan", "DELETE", "/scheduled-workouts/" + swa2, null);
        deny("delete A weigh-in date (B has none)", "DELETE", "/bodyweight/" + d("2026-01-10") + "", null);
        own("B weigh-in on A's date", "PUT", "/bodyweight/" + d("2026-01-10") + "", "{\"weightKg\": 50, \"userId\": " + meA + ", \"id\": 1}",
            r -> r.status() == 200 && num(r.json("$.weightKg")) == 50);
        own("mass-assign exercise", "POST", "/exercises", "{\"name\": \"B-MASS\", \"category\": \"CHEST\", \"id\": " + ea
                + ", \"userId\": " + meA + ", \"builtIn\": true, \"deleted\": false, \"pendingLogType\": \"REPS\", \"sourceId\": \"x\"}",
            r -> r.status() == 200 && num(r.json("$.id")) != ea && Boolean.FALSE.equals(r.json("$.builtIn"))
                && r.json("$.pendingLogType") == null);
        own("mass-assign workout", "POST", "/workouts", "{\"name\": \"B-MASS-W\", \"id\": " + wa + ", \"userId\": " + meA + "}",
            r -> r.status() == 200 && num(r.json("$.id")) != wa);
        own("mass-assign profile", "PUT", "/profile", "{\"name\": \"B2\", \"userId\": " + meA + "}",
            r -> r.status() == 200 && "B2".equals(r.json("$.name")));
        own("mass-assign plan", "POST", "/scheduled-workouts",
            "{\"date\": \"" + d("2026-12-23") + "\", \"workoutId\": " + wb + ", \"id\": " + swa + ", \"userId\": " + meA + "}",
            r -> r.status() == 200 && num(r.json("$.id")) != swa);
        own("finish B session w/ A exercises in list", "POST", "/sessions/" + sb2 + "/finish",
            "{\"exerciseIds\": [" + ea + ", " + ea2 + ", " + eb + "], \"updateWorkout\": true}", r -> r.status() == 200);
        own("B session exercises: no A exercise", "GET", "/sessions/" + sb2 + "/exercises", null,
            r -> r.status() == 200 && ((List<?>) JsonPath.read(r.body(),
                "$[?(@.exerciseId == " + ea + " || @.exerciseId == " + ea2 + ")]")).isEmpty());
        notFound("add A exercise to B finished session", "POST", "/sessions/" + sb + "/exercises", "{\"exerciseIds\": [" + ea + "]}");
        notFound("replace in B finished session w/ A ex", "PUT", "/sessions/" + sb + "/exercises/" + bi + "/replace/" + ea, null);
        own("B workout exercises", "GET", "/workouts/" + wb + "/exercises", null, r -> r.status() == 200);
        own("B hides builtin", "DELETE", "/exercises/" + bi3, null, r -> r.status() == 200);
        own("B resets builtin history", "DELETE", "/exercises/" + bi2 + "/history", null, r -> r.status() == 200);
        own("B resets builtin history keeping A's session (only B's sets go)", "DELETE",
            "/exercises/" + bi + "/history?keepSessionId=" + sa, null, r -> r.status() == 200 && num(r.json("$.sets")) == 1);
        own("B copies builtin", "POST", "/exercises/" + bi + "/copy", null,
            r -> r.status() == 200 && Boolean.FALSE.equals(r.json("$.builtIn")) && num(r.json("$.id")) != bi);
        deny("delete-account B, wrong password", "POST", "/auth/delete-account", "{\"password\": \"wrongpass\"}");
        own("logout-all B", "POST", "/auth/logout-all", null, r -> r.status() == 204);

        // ---------- A, after ----------
        Map<String, String> after = snapshot(tA, aReads);
        tB = token(must(call(null, "POST", "/auth/login", "{\"email\": \"" + EMAIL_B + "\", \"password\": \"" + PASSWORD + "\"}")));
        String builtInAfter = call(tB, "GET", "/exercises/" + bi, null).body();

        assertThat(failures).as("B's calls that weren't refused or kept to B").isEmpty();
        assertThat(after).as("A's data after B's calls").isEqualTo(before);
        assertThat(builtInAfter).as("the shared built-in, as B sees it").isEqualTo(builtInBefore);
        assertThat(after.get("/exercises/" + bi)).contains("A-SECRET-NOTE-BUILTIN");
        assertThat((List<?>) JsonPath.read(after.get("/exercises").substring("200 ".length()),"$[?(@.id == " + bi3 + ")]")).hasSize(1);
        assertThat(seenByB).as("A's data in what B was sent")
            .noneMatch(body -> body.contains("A-SECRET") || body.contains(EMAIL_A));
        assertThat(seenByB).as("hidden fields in what B was sent")
            .noneMatch(body -> body.matches("(?s).*\"(userId|passwordHash|tokenHash)\".*"));
        assertThat(before.values()).as("hidden fields in A's own reads")
            .noneMatch(body -> body.matches("(?s).*\"(userId|passwordHash|tokenHash|sourceId|viewerNote)\".*"));

        // ---------- B deletes its account: A and the built-ins stay ----------
        assertThat(call(tB, "POST", "/auth/delete-account", "{\"password\": \"" + PASSWORD + "\"}").status()).isEqualTo(204);
        assertThat(snapshot(tA, aReads)).as("A's data after B's account went").isEqualTo(after);
        assertThat(call(tB, "GET", "/auth/me", null).status()).isEqualTo(401);
        List<Number> builtInsLeft = JsonPath.read(call(tA, "GET", "/exercises", null).body(), "$[?(@.builtIn == true)].id");
        assertThat(builtInsLeft).hasSameSizeAs(allBuiltIns);
    }

    // ----- B's calls -----

    // Refused: 4xx, or nothing (204, an empty 200 or empty list).
    private void deny(String label, String method, String path) throws Exception {
        deny(label, method, path, null);
    }

    private void deny(String label, String method, String path, String body) throws Exception {
        Answer r = asB(method, path, body);
        boolean refused = r.status() == 404 || r.status() == 403 || r.status() == 400 || r.status() == 409
            || r.status() == 204 || (r.status() == 200 && (r.body().isEmpty() || r.body().equals("[]")));
        if (!refused) failures.add(label + ": " + method + " " + path + " -> " + r);
    }

    // Refused with exactly 404, the same as for an id that doesn't exist.
    private void notFound(String label, String method, String path, String body) throws Exception {
        Answer r = asB(method, path, body);
        if (r.status() != 404) failures.add(label + ": " + method + " " + path + " -> " + r + " (wanted 404)");
    }

    // B's own data: allowed, and only B's.
    private Answer own(String label, String method, String path, String body, Predicate<Answer> check) throws Exception {
        Answer r = asB(method, path, body);
        boolean ok;
        try {
            ok = check.test(r);
        } catch (RuntimeException e) {
            ok = false;
        }
        if (!ok) failures.add(label + ": " + method + " " + path + " -> " + r);
        return r;
    }

    private Answer asB(String method, String path, String body) throws Exception {
        Answer r = call(tB, method, path, body);
        seenByB.add(r.body());
        return r;
    }

    // ----- helpers -----

    private Map<String, String> snapshot(String token, List<String> paths) throws Exception {
        // Read fresh: the whole test is one transaction, so a set loaded
        // before its video was backed up would keep hasVideo (a formula,
        // read on load) false; each real request loads afresh.
        em.flush();
        em.clear();
        Map<String, String> out = new LinkedHashMap<>();
        // Fractions of a second dropped: a time read back from the database
        // is rounded to microseconds, the one first saved in this test isn't.
        for (String path : paths) {
            out.put(path, call(token, "GET", path, null).toString().replaceAll("(\\d\\d:\\d\\d:\\d\\d)\\.\\d+", "$1"));
        }
        return out;
    }

    private Answer call(String token, String method, String path, String body) throws Exception {
        MockHttpServletRequestBuilder req = request(HttpMethod.valueOf(method), path);
        if (token != null) req.header("Authorization", "Bearer " + token);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(body);
        MockHttpServletResponse res = mvc.perform(req).andReturn().getResponse();
        return new Answer(res.getStatus(), res.getContentAsString());
    }

    private static Answer must(Answer r) {
        assertThat(r.status()).as(r.body()).isLessThan(300);
        return r;
    }

    private static long id(Answer r) {
        return num(must(r).json("$.id"));
    }

    private static String token(Answer r) {
        return (String) r.json("$.token");
    }

    private static long num(Object value) {
        return ((Number) value).longValue();
    }

    private static String signupBody(String email) {
        return "{\"email\": \"" + email + "\", \"password\": \"" + PASSWORD + "\", \"inviteCode\": \""
            + TestAuth.INVITE_CODE + "\"}";
    }
}
