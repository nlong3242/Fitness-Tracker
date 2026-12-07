package com.tsu2track.fitness_tracker;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/* A server without the R2 settings (the tests' own default): set video
   backup says it isn't set up (503) instead of handing out links that
   can't work; deleting and listing have nothing to do and are fine. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class SetVideoOffWebTest {

    @Autowired MockMvc mvc;

    @Test
    void backupIsOffWithoutR2() throws Exception {
        String json = mvc.perform(post("/auth/signup").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"video-off@example.com\", \"password\": \"password123\", \"inviteCode\": \""
                    + TestAuth.INVITE_CODE + "\"}"))
            .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String bearer = "Bearer " + JsonPath.read(json, "$.token");

        mvc.perform(post("/sets/1/video/upload-url").header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"bytes\": 1000, \"durationSeconds\": 10}"))
            .andExpect(status().isServiceUnavailable());
        mvc.perform(get("/sets/1/video/download-url").header("Authorization", bearer))
            .andExpect(status().isServiceUnavailable());
        mvc.perform(delete("/sets/1/video").header("Authorization", bearer)).andExpect(status().isOk());
        mvc.perform(get("/set-videos").header("Authorization", bearer))
            .andExpect(status().isOk()).andExpect(jsonPath("$.videos").isEmpty())
            .andExpect(jsonPath("$.available").value(false));
    }
}
