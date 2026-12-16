package com.tsu2track.fitness_tracker;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/* The Lock Screen card's key stops working when the account logs out
   everywhere (S1-04): whoever had a copy of it can't keep updating the
   card. A password change keeps it: the server can't tell this phone's
   key from another's, and the app only asks for a new one when a workout
   starts, so this phone's card would lose its rest-end update mid-workout. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class LiveCardKeyEndsWebTest {
    private static final String NO_REST = "{\"pushToken\":null,\"restEndsAt\":null,\"readyState\":null}";

    @Autowired MockMvc mvc;

    private String cardKey(String bearer) throws Exception {
        String json = mvc.perform(post("/live-card").header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String key = JsonPath.read(json, "$.key");
        mvc.perform(put("/live-card/" + key).contentType(MediaType.APPLICATION_JSON).content(NO_REST))
            .andExpect(status().isNoContent());
        return key;
    }

    private void keyIsGone(String key) throws Exception {
        mvc.perform(put("/live-card/" + key).contentType(MediaType.APPLICATION_JSON).content(NO_REST))
            .andExpect(status().isNotFound());
    }

    @Test
    void logOutEverywhereEndsTheKey() throws Exception {
        String bearer = TestApi.signup(mvc, "card-logout@example.com");
        String key = cardKey(bearer);

        mvc.perform(post("/auth/logout-all").header("Authorization", bearer)).andExpect(status().isNoContent());

        keyIsGone(key);
    }
}
