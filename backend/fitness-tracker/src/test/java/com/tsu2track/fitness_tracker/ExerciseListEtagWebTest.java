package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/* The library list carries an ETag, so the app can keep the list on the
   device and only download it again when it changed. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ExerciseListEtagWebTest {

    @Autowired MockMvc mvc;

    private String bearer;

    @BeforeEach
    void setUp() throws Exception {
        bearer = signUp("etag@example.com");
    }

    private String signUp(String email) throws Exception {
        String json = mvc.perform(post("/auth/signup").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"" + email + "\", \"password\": \"password123\", \"inviteCode\": \""
                    + TestAuth.INVITE_CODE + "\"}"))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return "Bearer " + JsonPath.read(json, "$.token");
    }

    private MockHttpServletResponse list(String who, String ifNoneMatch) throws Exception {
        var req = get("/exercises").header("Authorization", who);
        if (ifNoneMatch != null) req.header("If-None-Match", ifNoneMatch);
        return mvc.perform(req).andReturn().getResponse();
    }

    @Test
    void anUnchangedListIs304AndAChangedOneComesAgain() throws Exception {
        MockHttpServletResponse first = list(bearer, null);
        assertThat(first.getStatus()).isEqualTo(200);
        String tag = first.getHeader("ETag");
        assertThat(tag).startsWith("W/\"");  // weak, so Tomcat still gzips it
        assertThat(first.getContentAsString()).startsWith("[");

        // Same list: empty 304, same tag.
        MockHttpServletResponse again = list(bearer, tag);
        assertThat(again.getStatus()).isEqualTo(304);
        assertThat(again.getContentAsString()).isEmpty();
        assertThat(again.getHeader("ETag")).isEqualTo(tag);

        // A new Custom exercise changes the list, so the old tag no longer matches.
        mvc.perform(post("/exercises").header("Authorization", bearer).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\": \"Etag Press\", \"category\": \"CHEST\"}"))
            .andExpect(status().isOk());
        MockHttpServletResponse changed = list(bearer, tag);
        assertThat(changed.getStatus()).isEqualTo(200);
        assertThat(changed.getHeader("ETag")).isNotEqualTo(tag);
        assertThat(changed.getContentAsString()).contains("Etag Press");

        // Another account's list differs (no Etag Press), so its tag does too.
        String other = signUp("etag-other@example.com");
        assertThat(list(other, changed.getHeader("ETag")).getStatus()).isEqualTo(200);
    }

    @Test
    void theIosAppMaySendAndReadTheTag() throws Exception {
        String origin = "http://127.0.0.1:5500";
        MockHttpServletResponse preflight = mvc.perform(options("/exercises")
                .header("Origin", origin)
                .header("Access-Control-Request-Method", "GET")
                .header("Access-Control-Request-Headers", "authorization,if-none-match"))
            .andReturn().getResponse();
        assertThat(preflight.getStatus()).isEqualTo(200);
        assertThat(preflight.getHeader("Access-Control-Allow-Headers")).containsIgnoringCase("If-None-Match");

        MockHttpServletResponse res = mvc.perform(get("/exercises").header("Authorization", bearer).header("Origin", origin))
            .andReturn().getResponse();
        assertThat(res.getHeader("Access-Control-Expose-Headers")).containsIgnoringCase("ETag");
    }
}
