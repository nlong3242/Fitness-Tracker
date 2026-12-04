package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;

/* The privacy page (the one page served) may be kept by the browser, checked each time
   (no-cache + Last-Modified, so unchanged ones are an empty 304); the
   API's answers are never kept. */
@SpringBootTest
@AutoConfigureMockMvc
class StaticFilesCacheWebTest {

    @Autowired MockMvc mvc;

    @Test
    void thePrivacyPageIsRevalidatedNotRedownloaded() throws Exception {
        MockHttpServletResponse first = mvc.perform(get("/privacy.html")).andReturn().getResponse();
        assertThat(first.getStatus()).isEqualTo(200);
        assertThat(first.getHeader("Cache-Control")).isEqualTo("no-cache");
        String lastModified = first.getHeader("Last-Modified");
        assertThat(lastModified).isNotBlank();

        MockHttpServletResponse again = mvc.perform(get("/privacy.html").header("If-Modified-Since", lastModified))
            .andReturn().getResponse();
        assertThat(again.getStatus()).isEqualTo(304);
        assertThat(again.getContentAsByteArray()).isEmpty();
    }

    @Test
    void apiAnswersStayUncached() throws Exception {
        MockHttpServletResponse res = mvc.perform(get("/health")).andReturn().getResponse();
        assertThat(res.getHeader("Cache-Control")).contains("no-store");
    }
}
