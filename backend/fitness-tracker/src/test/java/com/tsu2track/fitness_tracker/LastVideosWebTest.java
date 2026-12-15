package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.LongStream;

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

/* POST /workouts/{id}/last-videos: for each exercise and set position, the
   newest set with a video (the phone says which sets have one), so a set
   row in the live workout can play the last video filmed for it, even when
   the last time wasn't filmed. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class LastVideosWebTest {

    @Autowired MockMvc mvc;

    private String bearer;
    private long push;
    private long upper;
    private long bench;

    @BeforeEach
    void setUp() throws Exception {
        bearer = signup("lastvideos@example.com");
        push = id(send(post("/workouts"), "{\"name\": \"Push\"}"));
        upper = id(send(post("/workouts"), "{\"name\": \"Upper\"}"));
        bench = id(send(post("/exercises"), "{\"name\": \"Bench\", \"category\": \"CHEST\"}"));
    }

    @Test
    void eachPositionGetsItsNewestVideo() throws Exception {
        List<Long> first = doWorkout(push, bench, true, 3);    // sets 1 and 2 filmed
        List<Long> second = doWorkout(push, bench, true, 2);   // only set 1 filmed

        Map<Integer, Long> videos = positions(lastVideos(push, List.of(bench),
            List.of(first.get(0), first.get(1), second.get(0)), null), bench);
        assertThat(videos).containsExactlyInAnyOrderEntriesOf(Map.of(
            1, second.get(0),     // the newest at set 1
            2, first.get(1)));    // last time had none at set 2: the one before
    }

    @Test
    void onlyTheSetsGivenCount() throws Exception {
        List<Long> sets = doWorkout(push, bench, true, 2);

        assertThat(positions(lastVideos(push, List.of(bench), List.of(sets.get(1)), null), bench))
            .containsExactlyEntriesOf(Map.of(2, sets.get(1)));
        String none = lastVideos(push, List.of(bench), List.of(), null);
        assertThat((Map<?, ?>) JsonPath.read(none, "$.videos")).isEmpty();
    }

    @Test
    void eachSideIsCountedOnItsOwn() throws Exception {
        long row = id(send(post("/exercises"), "{\"name\": \"One Arm Row\", \"category\": \"BACK\", \"unilateral\": true}"));
        long session = id(send(post("/workouts/" + push + "/sessions"), "{}"));
        long l1 = set(session, row, "LEFT");
        long r1 = set(session, row, "RIGHT");
        long l2 = set(session, row, "LEFT");
        send(post("/sessions/" + session + "/finish"), "{}");

        String json = lastVideos(push, List.of(row), List.of(r1, l2), null);
        List<Map<String, Object>> videos = JsonPath.read(json, "$.videos." + row);
        assertThat(videos).extracting(v -> v.get("side") + " " + v.get("position") + " " + ((Number) v.get("setId")).longValue())
            .containsExactly("LEFT 2 " + l2, "RIGHT 1 " + r1);
        assertThat(l1).isPositive();
    }

    @Test
    void doneInThisWorkoutOnlyThisWorkoutsVideosCount() throws Exception {
        List<Long> here = doWorkout(push, bench, true, 1);
        List<Long> there = doWorkout(upper, bench, true, 1);

        assertThat(positions(lastVideos(push, List.of(bench), List.of(here.get(0), there.get(0)), null), bench))
            .containsExactlyEntriesOf(Map.of(1, here.get(0)));
    }

    @Test
    void neverDoneHereAnyWorkoutsVideosCount() throws Exception {
        List<Long> there = doWorkout(upper, bench, true, 1);

        assertThat(positions(lastVideos(push, List.of(bench), List.of(there.get(0)), null), bench))
            .containsExactlyEntriesOf(Map.of(1, there.get(0)));
    }

    @Test
    void theWorkoutInProgressAndLaterTimesDoNotCount() throws Exception {
        List<Long> before = doWorkout(push, bench, true, 1);
        long resumed = id(send(post("/workouts/" + push + "/sessions"), "{}"));
        long today = set(resumed, bench, null);

        // Unfinished: never last time.
        assertThat(positions(lastVideos(push, List.of(bench), List.of(before.get(0), today), null), bench))
            .containsExactlyEntriesOf(Map.of(1, before.get(0)));
        // Resuming the older one: a later time doesn't count either.
        send(post("/sessions/" + resumed + "/finish"), "{}");
        long first = sessionOf(before);
        String json = lastVideos(push, List.of(bench), List.of(before.get(0), today), first);
        assertThat((Map<?, ?>) JsonPath.read(json, "$.videos")).isEmpty();
    }

    @Test
    void anotherAccountsSetsDoNotCount() throws Exception {
        List<Long> mine = doWorkout(push, bench, true, 1);
        bearer = signup("nosy-videos@example.com");
        long theirs = id(send(post("/workouts"), "{\"name\": \"Theirs\"}"));

        String json = lastVideos(theirs, List.of(bench), mine, null);
        assertThat((Map<?, ?>) JsonPath.read(json, "$.videos")).isEmpty();
    }

    @Test
    void tooManySetIdsAreRefused() throws Exception {
        List<Long> ids = LongStream.rangeClosed(1, 2001).boxed().collect(Collectors.toList());
        mvc.perform(post("/workouts/" + push + "/last-videos").header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content(body(List.of(bench), ids, null)))
            .andExpect(status().isBadRequest());
    }

    // --- helpers ---

    // "Last time" in this workout is a finished session, as it is in any
    // workout: the open one (asked without beforeSessionId) doesn't count
    // (Refactor Plan 2, Q3-10).
    @Test
    void lastTimeIsAFinishedSessionNotTheOpenOne() throws Exception {
        List<Long> done = doWorkout(push, bench, true, 3);
        doWorkout(push, bench, false, 1);

        String json = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                .get("/workouts/" + push + "/exercises/" + bench + "/last-sets")
                .header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        List<Number> ids = JsonPath.read(json, "$[*].id");
        assertThat(ids.stream().map(Number::longValue).toList()).isEqualTo(done);
    }

    private final Map<List<Long>, Long> sessions = new java.util.HashMap<>();

    // A session of the workout with this many sets (60 × 5); their ids.
    private List<Long> doWorkout(long workoutId, long exerciseId, boolean finish, int count) throws Exception {
        long session = id(send(post("/workouts/" + workoutId + "/sessions"), "{}"));
        List<Long> ids = new ArrayList<>();
        for (int i = 0; i < count; i++) ids.add(set(session, exerciseId, null));
        if (finish) send(post("/sessions/" + session + "/finish"), "{}");
        sessions.put(ids, session);
        return Collections.unmodifiableList(ids);
    }

    private long sessionOf(List<Long> sets) {
        return sessions.get(sets);
    }

    private long set(long session, long exerciseId, String side) throws Exception {
        String sideJson = side == null ? "" : ", \"side\": \"" + side + "\"";
        return id(send(post("/sessions/" + session + "/sets?exerciseId=" + exerciseId), "{\"weight\": 60, \"reps\": 5" + sideJson + "}"));
    }

    private String lastVideos(long workoutId, List<Long> exerciseIds, List<Long> setIds, Long beforeSessionId) throws Exception {
        return send(post("/workouts/" + workoutId + "/last-videos"), body(exerciseIds, setIds, beforeSessionId));
    }

    private static String body(List<Long> exerciseIds, List<Long> setIds, Long beforeSessionId) {
        return "{\"exerciseIds\": " + exerciseIds + ", \"setIds\": " + setIds
            + (beforeSessionId != null ? ", \"beforeSessionId\": " + beforeSessionId : "") + "}";
    }

    // position → set id, for an exercise without sides.
    private static Map<Integer, Long> positions(String json, long exerciseId) {
        List<Map<String, Object>> videos = JsonPath.read(json, "$.videos." + exerciseId);
        Map<Integer, Long> out = new java.util.LinkedHashMap<>();
        for (Map<String, Object> v : videos) {
            assertThat(v.get("side")).isNull();
            out.put(((Number) v.get("position")).intValue(), ((Number) v.get("setId")).longValue());
        }
        return out;
    }

    private String send(MockHttpServletRequestBuilder request, String body) throws Exception {
        return mvc.perform(request.header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private static long id(String json) {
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
