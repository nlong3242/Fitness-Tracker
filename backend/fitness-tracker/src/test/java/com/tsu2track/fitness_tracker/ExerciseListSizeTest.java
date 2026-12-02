package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.List;
import java.util.zip.GZIPOutputStream;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;
import com.tsu2track.fitness_tracker.service.BuiltInExercises;

import tools.jackson.databind.ObjectMapper;

/* GET /exercises with the real built-in file stays small. The app loads the
   whole list in one go (search and filters run on the phone over all of
   it), so it should carry only what a row and the filters need: no cues,
   pictures or other per-exercise detail, which belong on
   GET /exercises/{id}. If this fails, the list grew something heavy, or
   grew past what loading it whole suits: rethink that before raising the
   limit. 883 exercises were about 17 KB gzipped.

   The real file is loaded inside this test's transaction, which is rolled
   back, and the test file is loaded again after: the other tests share the
   database and expect the test file's 11. (Its own context with the real
   file wrote all 883 into that shared database when it started, and
   BuiltInExercisesTest then failed whenever it ran after this one.) */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ExerciseListSizeTest {

    private static final int LIMIT_GZIPPED_BYTES = 60 * 1024;

    @Autowired MockMvc mvc;
    @Autowired BuiltInExercises builtInExercises;
    @Autowired ObjectMapper objectMapper;

    @Test
    void theListStaysSmall() throws Exception {
        try (InputStream in = new ClassPathResource("builtin-exercises.json").getInputStream()) {
            builtInExercises.load(List.of(objectMapper.readValue(in, BuiltInExercises.Entry[].class)));
        }
        try {
            checkTheList();
        } finally {
            builtInExercises.loadFile();
        }
    }

    private void checkTheList() throws Exception {
        String signup = mvc.perform(post("/auth/signup").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"size@example.com\", \"password\": \"password123\", \"inviteCode\": \""
                    + TestAuth.INVITE_CODE + "\"}"))
            .andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString();
        String token = JsonPath.read(signup, "$.token");

        byte[] body = mvc.perform(get("/exercises").header("Authorization", "Bearer " + token))
            .andExpect(status().isOk())
            .andReturn().getResponse().getContentAsByteArray();
        ByteArrayOutputStream zipped = new ByteArrayOutputStream();
        try (GZIPOutputStream gzip = new GZIPOutputStream(zipped)) {
            gzip.write(body);
        }

        int count = JsonPath.<Integer>read(new String(body, java.nio.charset.StandardCharsets.UTF_8), "$.length()");
        assertThat(count).as("the real file's exercises are in the list").isGreaterThan(800);
        assertThat(zipped.size())
            .as("GET /exercises gzipped (%d exercises, %d KB raw)", count, body.length / 1024)
            .isLessThan(LIMIT_GZIPPED_BYTES);
    }
}
