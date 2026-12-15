package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;
import com.tsu2track.fitness_tracker.service.SetVideoService;
import com.tsu2track.fitness_tracker.service.VideoStorage;

import jakarta.persistence.EntityManager;

/* Set videos backed up to R2 (SetVideoService), with R2 in memory
   (FakeVideoStorage): the upload link, the phone's PUT, complete, hasVideo
   on the set, the download link, replacing and deleting a set's video, the
   limits, the 3 GB an account may keep, other accounts' sets, and the
   sweeps that delete the videos of sets deleted any other way. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class SetVideoWebTest {

    @Autowired MockMvc mvc;
    @Autowired EntityManager entityManager;
    @Autowired JdbcTemplate jdbc;
    @Autowired SetVideoService service;

    @TestBean VideoStorage storage;
    static VideoStorage storage() { return new FakeVideoStorage(); }

    @TestBean Clock clock;
    static Clock clock() { return new TestClock(); }

    private FakeVideoStorage r2;
    private String a;
    private long workout;
    private long exercise;

    @BeforeEach
    void setUp() throws Exception {
        r2 = (FakeVideoStorage) storage;
        r2.objects.clear();
        r2.failDeletes = false;
        a = signup("video-a@example.com");
        workout = id(send(a, post("/workouts"), "{\"name\": \"Push\"}"));
        exercise = id(send(a, post("/exercises"), "{\"name\": \"Bench\", \"category\": \"CHEST\"}"));
    }

    @AfterEach
    void realTime() {
        TestClock.real(clock);
    }

    @Test
    void uploadedVideoShowsOnTheSetAndDownloads() throws Exception {
        long[] w = workout(true, 1);
        long set = w[1];

        String link = uploadLink(a, set, 30_000_000, 45.5);
        long uploadId = JsonPath.<Number>read(link, "$.uploadId").longValue();
        String url = JsonPath.read(link, "$.url");
        assertThat(url).contains("?put");
        assertThat(hasVideo(w[0], set)).isFalse();

        r2.put(FakeVideoStorage.keyOf(url), 29_500_000);
        complete(a, set, uploadId).andExpect(status().isOk())
            .andExpect(jsonPath("$.setId").value(set))
            .andExpect(jsonPath("$.bytes").value(29_500_000))
            .andExpect(jsonPath("$.durationSeconds").value(45.5));

        assertThat(hasVideo(w[0], set)).isTrue();
        String download = call(a, get("/sets/" + set + "/video/download-url")).andExpect(status().isOk())
            .andExpect(jsonPath("$.bytes").value(29_500_000))
            .andReturn().getResponse().getContentAsString();
        assertThat(FakeVideoStorage.keyOf(JsonPath.read(download, "$.url"))).isEqualTo(FakeVideoStorage.keyOf(url));

        call(a, get("/set-videos")).andExpect(status().isOk())
            .andExpect(jsonPath("$.videos[0].setId").value(set))
            .andExpect(jsonPath("$.totalBytes").value(29_500_000))
            .andExpect(jsonPath("$.capBytes").value(SetVideoService.CAP_BYTES))
            .andExpect(jsonPath("$.available").value(true));
    }

    @Test
    void objectKeysNameTheAccountAndSetAndNeverRepeat() throws Exception {
        long set = workout(true, 1)[1];
        String first = FakeVideoStorage.keyOf(JsonPath.read(uploadLink(a, set, 1000, 10), "$.url"));
        String second = FakeVideoStorage.keyOf(JsonPath.read(uploadLink(a, set, 1000, 10), "$.url"));

        assertThat(first).startsWith("set-videos/u").contains("/s" + set + "/").endsWith(".mov");
        assertThat(second).isNotEqualTo(first);
    }

    @Test
    void completeBeforeTheUploadIsAConflict() throws Exception {
        long set = workout(true, 1)[1];
        long uploadId = JsonPath.<Number>read(uploadLink(a, set, 1000, 10), "$.uploadId").longValue();

        complete(a, set, uploadId).andExpect(status().isConflict());
        call(a, get("/sets/" + set + "/video/download-url")).andExpect(status().isNotFound());
    }

    @Test
    void completeTwiceIsTheSameAnswer() throws Exception {
        long set = workout(true, 1)[1];
        long uploadId = upload(a, set, 5000);

        complete(a, set, uploadId).andExpect(status().isOk()).andExpect(jsonPath("$.bytes").value(5000));
    }

    @Test
    void sizeAndLengthLimits() throws Exception {
        long set = workout(true, 1)[1];
        send(a, post("/sets/" + set + "/video/upload-url"),
            "{\"bytes\": " + (SetVideoService.MAX_BYTES + 1) + ", \"durationSeconds\": 60}").andExpect(status().isBadRequest());
        send(a, post("/sets/" + set + "/video/upload-url"), "{\"bytes\": 1000, \"durationSeconds\": 125}")
            .andExpect(status().isBadRequest());
        send(a, post("/sets/" + set + "/video/upload-url"), "{\"bytes\": 0, \"durationSeconds\": 10}")
            .andExpect(status().isBadRequest());
        send(a, post("/sets/" + set + "/video/upload-url"), "{\"durationSeconds\": 10}").andExpect(status().isBadRequest());
        send(a, post("/sets/" + set + "/video/upload-url"), "{\"bytes\": 1000}").andExpect(status().isBadRequest());
        // 2:00 exactly, and a second over for the phone's rounding, are fine.
        send(a, post("/sets/" + set + "/video/upload-url"), "{\"bytes\": 1000, \"durationSeconds\": 120.9}")
            .andExpect(status().isOk());
    }

    @Test
    void aFileBiggerThanSaidOverTheLimitIsDeletedNotKept() throws Exception {
        long set = workout(true, 1)[1];
        String link = uploadLink(a, set, 1000, 10);
        String key = FakeVideoStorage.keyOf(JsonPath.read(link, "$.url"));
        r2.put(key, SetVideoService.MAX_BYTES + 1);

        complete(a, set, JsonPath.<Number>read(link, "$.uploadId").longValue()).andExpect(status().isBadRequest());
        assertThat(r2.objects).doesNotContainKey(key);
        assertThat(rows()).isZero();
    }

    @Test
    void aNewVideoReplacesTheSetsEarlierOne() throws Exception {
        long set = workout(true, 1)[1];
        upload(a, set, 1000);
        String firstKey = onlyKey();

        upload(a, set, 2000);

        assertThat(r2.objects).hasSize(1).doesNotContainKey(firstKey);
        call(a, get("/sets/" + set + "/video/download-url")).andExpect(jsonPath("$.bytes").value(2000));
    }

    @Test
    void anUnusedLinkIsDroppedWhenTheSetAsksAgain() throws Exception {
        long set = workout(true, 1)[1];
        uploadLink(a, set, 1000, 10);
        uploadLink(a, set, 1000, 10);

        assertThat(rows()).isEqualTo(1);
    }

    @Test
    void deletingTheSetsVideoDeletesItInR2() throws Exception {
        long[] w = workout(true, 1);
        upload(a, w[1], 1000);

        call(a, delete("/sets/" + w[1] + "/video")).andExpect(status().isOk());

        assertThat(r2.objects).isEmpty();
        assertThat(rows()).isZero();
        assertThat(hasVideo(w[0], w[1])).isFalse();
        // Nothing there: still fine.
        call(a, delete("/sets/" + w[1] + "/video")).andExpect(status().isOk());
    }

    @Test
    void theOldestVideosGoToStayUnder3Gb() throws Exception {
        long[] w = workout(true, 3);
        // Two big ones already backed up (made-up sizes), the older first.
        long older = uploadedRow(w[1], 1_700_000_000L, Instant.now().minus(Duration.ofDays(2)));
        uploadedRow(w[2], 1_500_000_000L, Instant.now().minus(Duration.ofDays(1)));

        // 3.2e9 + 5e7 is over 3 GB: the older one goes.
        upload(a, w[3], 50_000_000);

        assertThat(jdbc.queryForList("select set_id from set_video order by set_id", Long.class))
            .containsExactly(w[2], w[3]);
        assertThat(r2.objects).doesNotContainKey("key-" + older);
    }

    @Test
    void replacingASetsVideoDoesntCountItsOldOneTowardsTheCap() throws Exception {
        long[] w = workout(true, 2);
        uploadedRow(w[1], 1_700_000_000L, Instant.now().minus(Duration.ofDays(2)));
        uploadedRow(w[2], 1_500_000_000L, Instant.now().minus(Duration.ofDays(1)));

        // With its old 1.5e9 counted, 3.2e9 + 5e7 would be over 3 GB and
        // w[1]'s video would go; replaced, it's 1.75e9: nothing goes.
        upload(a, w[2], 50_000_000);

        assertThat(jdbc.queryForList("select set_id from set_video order by set_id", Long.class))
            .containsExactly(w[1], w[2]);
    }

    @Test
    void anotherAccountsSetIsNotFound() throws Exception {
        long set = workout(true, 1)[1];
        long uploadId = upload(a, set, 1000);
        String b = signup("video-b@example.com");

        send(b, post("/sets/" + set + "/video/upload-url"), "{\"bytes\": 1000, \"durationSeconds\": 10}")
            .andExpect(status().isNotFound());
        complete(b, set, uploadId).andExpect(status().isNotFound());
        call(b, get("/sets/" + set + "/video/download-url")).andExpect(status().isNotFound());
        call(b, delete("/sets/" + set + "/video")).andExpect(status().isOk());
        call(b, get("/set-videos")).andExpect(jsonPath("$.videos").isEmpty());

        assertThat(r2.objects).hasSize(1);
        call(a, get("/sets/" + set + "/video/download-url")).andExpect(status().isOk());
    }

    @Test
    void theSweepDeletesTheVideosOfDeletedSetsAndWorkouts() throws Exception {
        long[] one = workout(true, 2);
        upload(a, one[1], 1000);
        upload(a, one[2], 1000);
        long[] two = workout(true, 1);
        upload(a, two[1], 1000);

        call(a, delete("/sets/" + one[1])).andExpect(status().isOk());
        entityManager.flush();
        entityManager.clear();
        call(a, delete("/sessions/" + two[0])).andExpect(status().isOk());
        entityManager.flush();

        assertThat(service.sweepVideos()).isEqualTo(2);
        assertThat(jdbc.queryForList("select set_id from set_video", Long.class)).containsExactly(one[2]);
        assertThat(r2.objects).hasSize(1);
        call(a, get("/set-videos")).andExpect(jsonPath("$.videos.length()").value(1));
    }

    @Test
    void deletingTheAccountDeletesItsVideos() throws Exception {
        long set = workout(true, 1)[1];
        upload(a, set, 1000);

        send(a, post("/auth/delete-account"), "{\"password\": \"password123\"}").andExpect(status().isNoContent());

        assertThat(r2.objects).isEmpty();
        assertThat(rows()).isZero();
    }

    @Test
    void anAccountIsDeletedEvenWithR2Unreachable() throws Exception {
        long set = workout(true, 1)[1];
        upload(a, set, 1000);
        r2.failDeletes = true;

        send(a, post("/auth/delete-account"), "{\"password\": \"password123\"}").andExpect(status().isNoContent());
        assertThat(rows()).isZero();
        assertThat(r2.objects).hasSize(1);

        // Later, the nightly sweep: an object with no row, over an hour old.
        r2.failDeletes = false;
        String key = onlyKey();
        r2.put(key, 1000, Duration.ofHours(2));
        assertThat(service.sweepStray()).isEqualTo(1);
        assertThat(r2.objects).isEmpty();
    }

    @Test
    void aWrongPasswordDeletesNoVideos() throws Exception {
        long set = workout(true, 1)[1];
        upload(a, set, 1000);

        send(a, post("/auth/delete-account"), "{\"password\": \"wrong-one\"}").andExpect(status().isBadRequest());

        assertThat(r2.objects).hasSize(1);
        assertThat(rows()).isEqualTo(1);
    }

    @Test
    void aLinkNotUsedForADayIsSweptUp() throws Exception {
        long set = workout(true, 1)[1];
        String key = FakeVideoStorage.keyOf(JsonPath.read(uploadLink(a, set, 1000, 10), "$.url"));
        // Half uploaded, never completed.
        r2.put(key, 500);

        assertThat(service.sweepVideos()).isZero();
        TestClock.on(clock, LocalDate.now().plusDays(2));
        assertThat(service.sweepVideos()).isEqualTo(1);
        assertThat(r2.objects).isEmpty();
    }

    @Test
    void aDeleteThatFailsIsTriedAgainNextSweep() throws Exception {
        long set = workout(true, 1)[1];
        upload(a, set, 1000);
        call(a, delete("/sets/" + set)).andExpect(status().isOk());
        entityManager.flush();

        r2.failDeletes = true;
        assertThat(service.sweepVideos()).isZero();
        assertThat(rows()).isEqualTo(1);

        r2.failDeletes = false;
        assertThat(service.sweepVideos()).isEqualTo(1);
        assertThat(rows()).isZero();
        assertThat(r2.objects).isEmpty();
    }

    // The upload link still works for its 6 hours after complete: a file put
    // there afterwards that isn't the one checked (another size, or over
    // the limit) goes with its row at the nightly sweep (Refactor Plan 2,
    // S1-01). The one checked stays.
    @Test
    void aFileReplacedAfterCompleteIsSweptWithItsRow() throws Exception {
        long replaced = workout(true, 1)[1];
        upload(a, replaced, 1000);
        String replacedKey = onlyKey();
        long kept = workout(true, 1)[1];
        upload(a, kept, 2000);
        String keptKey = r2.objects.keySet().stream().filter(k -> !k.equals(replacedKey)).findFirst().orElseThrow();
        r2.put(replacedKey, SetVideoService.MAX_BYTES + 1, Duration.ofMinutes(5));

        assertThat(service.sweepStray()).isEqualTo(1);
        assertThat(r2.objects.keySet()).containsExactly(keptKey);
        assertThat(rows()).isEqualTo(1);
    }

    @Test
    void strayObjectsAreDeletedOnceOldEnough() throws Exception {
        long set = workout(true, 1)[1];
        upload(a, set, 1000);
        String kept = onlyKey();
        r2.put("set-videos/u1/s1/old-stray.mov", 10, Duration.ofHours(2));
        r2.put("set-videos/u1/s1/young-stray.mov", 10, Duration.ofMinutes(5));
        r2.put("something-else/old.mov", 10, Duration.ofDays(3));

        assertThat(service.sweepStray()).isEqualTo(1);
        assertThat(r2.objects.keySet())
            .containsExactlyInAnyOrder(kept, "set-videos/u1/s1/young-stray.mov", "something-else/old.mov");
    }

    @Test
    void needsALogin() throws Exception {
        mvc.perform(get("/set-videos")).andExpect(status().isUnauthorized());
        mvc.perform(post("/sets/1/video/upload-url").contentType(MediaType.APPLICATION_JSON)
            .content("{\"bytes\": 1000, \"durationSeconds\": 10}")).andExpect(status().isUnauthorized());
        mvc.perform(get("/sets/1/video/download-url")).andExpect(status().isUnauthorized());
    }

    // --- helpers ---

    // The whole round: link, the phone's PUT of `bytes`, complete → upload id.
    private long upload(String bearer, long set, long bytes) throws Exception {
        String link = uploadLink(bearer, set, bytes, 30);
        long uploadId = JsonPath.<Number>read(link, "$.uploadId").longValue();
        r2.put(FakeVideoStorage.keyOf(JsonPath.read(link, "$.url")), bytes);
        complete(bearer, set, uploadId).andExpect(status().isOk());
        return uploadId;
    }

    private String uploadLink(String bearer, long set, long bytes, double seconds) throws Exception {
        return send(bearer, post("/sets/" + set + "/video/upload-url"),
                "{\"bytes\": " + bytes + ", \"durationSeconds\": " + seconds + "}")
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    private ResultActions complete(String bearer, long set, long uploadId) throws Exception {
        return send(bearer, post("/sets/" + set + "/video/complete"), "{\"uploadId\": " + uploadId + "}");
    }

    // An already backed-up video of `bytes` (no request: a size no test uploads).
    private long uploadedRow(long set, long bytes, Instant uploaded) {
        long userId = jdbc.queryForObject("select id from app_user where email = 'video-a@example.com'", Long.class);
        jdbc.update("insert into set_video (user_id, set_id, object_key, bytes, duration_seconds, created_at, uploaded_at)"
            + " values (?, ?, ?, ?, 60, ?, ?)", userId, set, "pending-key", bytes, Timestamp.from(uploaded), Timestamp.from(uploaded));
        long id = jdbc.queryForObject("select id from set_video where object_key = 'pending-key'", Long.class);
        jdbc.update("update set_video set object_key = ? where id = ?", "key-" + id, id);
        r2.put("key-" + id, bytes);
        return id;
    }

    private boolean hasVideo(long session, long set) throws Exception {
        entityManager.flush();
        entityManager.clear();
        String json = call(a, get("/sessions/" + session + "/sets")).andExpect(status().isOk())
            .andReturn().getResponse().getContentAsString();
        List<Boolean> found = JsonPath.read(json, "$[?(@.id == " + set + ")].hasVideo");
        return found.get(0);
    }

    private int rows() {
        return jdbc.queryForObject("select count(*) from set_video", Integer.class);
    }

    private String onlyKey() {
        assertThat(r2.objects).hasSize(1);
        return r2.objects.keySet().iterator().next();
    }

    private long[] workout(boolean finish, int n) throws Exception {
        long[] ids = new long[n + 1];
        ids[0] = id(send(a, post("/workouts/" + workout + "/sessions"), "{}"));
        for (int i = 1; i <= n; i++) {
            ids[i] = id(send(a, post("/sessions/" + ids[0] + "/sets?exerciseId=" + exercise), "{\"weight\": 80, \"reps\": 5}"));
        }
        if (finish) send(a, post("/sessions/" + ids[0] + "/finish"), "{}").andExpect(status().isOk());
        return ids;
    }

    private ResultActions call(String bearer, MockHttpServletRequestBuilder request) throws Exception {
        return mvc.perform(request.header("Authorization", bearer));
    }

    private ResultActions send(String bearer, MockHttpServletRequestBuilder request, String body) throws Exception {
        return mvc.perform(request.header("Authorization", bearer)
            .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private static long id(ResultActions result) throws Exception {
        return ((Number) JsonPath.read(result.andExpect(status().is2xxSuccessful())
            .andReturn().getResponse().getContentAsString(), "$.id")).longValue();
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
