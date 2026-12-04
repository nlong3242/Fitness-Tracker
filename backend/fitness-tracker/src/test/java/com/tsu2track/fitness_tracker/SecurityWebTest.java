package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.ObjectMapper;

import com.tsu2track.fitness_tracker.security.BodySizeLimitFilter;

/* What every request goes through before a controller (SecurityConfig):
   the body size cap (M1), the open pages and health check, and the
   security headers (M12). */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class SecurityWebTest {

    private static final String CSP = "default-src 'none'; script-src 'self'; style-src 'self'; "
        + "img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; "
        + "base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper objectMapper;

    // --- M1: body size cap ---

    @Test
    void aOneMegabyteLoginBodyIsA413() throws Exception {
        String body = "{\"email\": \"a@b.co\", \"password\": \"" + "x".repeat(1 << 20) + "\"}";

        mvc.perform(post("/auth/login").contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().isContentTooLarge())
            .andExpect(jsonPath("$.status").value(413))
            .andExpect(jsonPath("$.errors[0].field").value("(body)"));
    }

    // Before the token check: a big body without a token isn't even read.
    @Test
    void theCapComesBeforeTheToken() throws Exception {
        mvc.perform(post("/workouts").contentType(MediaType.APPLICATION_JSON).content("x".repeat(70_000)))
            .andExpect(status().isContentTooLarge());
    }

    @Test
    void aBodyJustUnderTheCapGoesThrough() throws Exception {
        String body = "{\"email\": \"a@b.co\", \"password\": \"" + "x".repeat(60_000) + "\"}";

        // Through to validation: the password is over LoginRequest's 1024.
        mvc.perform(post("/auth/login").contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("password"));
    }

    @Test
    void loginFieldsHaveLengthCaps() throws Exception {
        String email = "a".repeat(316) + "@b.co";   // 321 characters
        mvc.perform(post("/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"" + email + "\", \"password\": \"x\"}"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("email"));
    }

    // A chunked body has no Content-Length: the filter reads up to the cap.
    @Test
    void aChunkedBodyOverTheCapIsA413AndOneUnderIsPassedOn() throws Exception {
        var filter = new BodySizeLimitFilter(objectMapper);

        MockHttpServletResponse big = new MockHttpServletResponse();
        String[] seen = { null };
        filter.doFilter(chunked(BodySizeLimitFilter.MAX_BODY_BYTES + 1), big, (req, res) -> seen[0] = "reached");
        assertThat(big.getStatus()).isEqualTo(413);
        assertThat(seen[0]).isNull();

        MockHttpServletResponse small = new MockHttpServletResponse();
        filter.doFilter(chunked(1000), small,
            (req, res) -> seen[0] = new String(req.getInputStream().readAllBytes()));
        assertThat(small.getStatus()).isEqualTo(200);
        assertThat(seen[0]).hasSize(1000);
    }

    private static MockHttpServletRequest chunked(int bytes) {
        var request = new MockHttpServletRequest("POST", "/auth/login") {
            @Override public long getContentLengthLong() { return -1; }
            @Override public int getContentLength() { return -1; }
        };
        request.setContent("y".repeat(bytes).getBytes());
        return request;
    }

    // --- Open pages and the health check ---

    // Only the privacy page is open; the app's pages aren't served, even
    // when their files are there (test resources have index.html and
    // src/main.js, as an image built the old way would).
    @Test
    void onlyThePrivacyPageOpensWithoutATokenNotTheAppOrTheApi() throws Exception {
        mvc.perform(get("/privacy.html")).andExpect(status().isOk());

        mvc.perform(get("/")).andExpect(status().isUnauthorized());
        mvc.perform(get("/index.html")).andExpect(status().isUnauthorized());
        mvc.perform(get("/src/main.js")).andExpect(status().isUnauthorized());
        mvc.perform(get("/styles/main.css")).andExpect(status().isUnauthorized());
        mvc.perform(get("/images/onboarding/log.webp")).andExpect(status().isUnauthorized());

        mvc.perform(get("/workouts")).andExpect(status().isUnauthorized());
        mvc.perform(get("/auth/me")).andExpect(status().isUnauthorized());
        mvc.perform(get("/sessions/overview")).andExpect(status().isUnauthorized());
        // Open for GET only.
        mvc.perform(post("/privacy.html")).andExpect(status().isUnauthorized());
    }

    @Test
    void healthIsOpenAndSaysOk() throws Exception {
        mvc.perform(get("/health"))
            .andExpect(status().isOk())
            .andExpect(content().string("ok"));
    }

    // --- M12: headers ---

    @Test
    void everyResponseHasTheSecurityHeaders() throws Exception {
        for (var request : new org.springframework.test.web.servlet.RequestBuilder[] {
                get("/privacy.html"), get("/workouts"), get("/health") }) {
            mvc.perform(request)
                .andExpect(header().string("Content-Security-Policy", CSP))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Referrer-Policy", "no-referrer"))
                .andExpect(header().string("Permissions-Policy", containsString("camera=()")))
                .andExpect(header().string("X-Frame-Options", "DENY"));
        }
    }

    // HSTS means something only over HTTPS, so only HTTPS gets it.
    @Test
    void hstsOnlyOverHttps() throws Exception {
        mvc.perform(get("/health").secure(true))
            .andExpect(header().string("Strict-Transport-Security", "max-age=31536000"));
        mvc.perform(get("/health"))
            .andExpect(header().doesNotExist("Strict-Transport-Security"));
    }
}
