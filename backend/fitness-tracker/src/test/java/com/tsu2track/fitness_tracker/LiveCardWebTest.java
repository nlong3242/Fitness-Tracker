package com.tsu2track.fitness_tracker;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import com.tsu2track.fitness_tracker.security.AuthConfig;
import com.tsu2track.fitness_tracker.security.SecurityConfig;
import com.tsu2track.fitness_tracker.service.LiveCardService;

/* HTTP layer of the Lock Screen card: a key only for a logged-in account;
   the rest sent with the key alone (no login, as the phone's native side
   sends it); what isn't a rest in progress is refused before the service. */
@WebMvcTest(controllers = LiveCardController.class)
@Import({ SecurityConfig.class, TestAuth.class, AuthConfig.class })
class LiveCardWebTest {
    private static final String KEY = "a".repeat(40) + "_-Z";
    private static final String TOKEN = "ab12cd34ef56ab12cd34ef56ab12cd34";
    private static final String READY = "{\\\"exerciseName\\\":\\\"Bench\\\"}";

    @Autowired MockMvc mvc;
    @MockitoBean LiveCardService service;

    private static String body(String token, Long endsAt, String ready) {
        return "{\"pushToken\":" + (token == null ? "null" : "\"" + token + "\"")
            + ",\"restEndsAt\":" + endsAt
            + ",\"readyState\":" + (ready == null ? "null" : "\"" + ready + "\"") + "}";
    }

    private static long inSeconds(long s) {
        return Instant.now().plusSeconds(s).toEpochMilli();
    }

    @Test
    void aKeyNeedsALogin() throws Exception {
        mvc.perform(post("/live-card")).andExpect(status().isUnauthorized());
        verify(service, never()).newKey(anyLong());
    }

    @Test
    void aLoggedInAccountGetsAKey() throws Exception {
        when(service.newKey(anyLong())).thenReturn(KEY);
        mvc.perform(post("/live-card").header("Authorization", TestAuth.BEARER))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.key").value(KEY));
    }

    @Test
    void theRestGoesWithTheKeyAloneNoLogin() throws Exception {
        when(service.update(eq(KEY), eq(TOKEN), any(), anyString())).thenReturn(true);
        long end = inSeconds(90);
        mvc.perform(put("/live-card/" + KEY).contentType(MediaType.APPLICATION_JSON).content(body(TOKEN, end, READY)))
            .andExpect(status().isNoContent());
        verify(service).update(KEY, TOKEN, Instant.ofEpochMilli(end), "{\"exerciseName\":\"Bench\"}");
    }

    @Test
    void noRestNeedsNoLook() throws Exception {
        when(service.update(eq(KEY), isNull(), isNull(), isNull())).thenReturn(true);
        mvc.perform(put("/live-card/" + KEY).contentType(MediaType.APPLICATION_JSON).content(body(null, null, null)))
            .andExpect(status().isNoContent());
    }

    @Test
    void anUnknownKeyIsNotFound() throws Exception {
        when(service.update(anyString(), any(), any(), any())).thenReturn(false);
        when(service.end(anyString())).thenReturn(false);
        mvc.perform(put("/live-card/" + KEY).contentType(MediaType.APPLICATION_JSON).content(body(TOKEN, null, null)))
            .andExpect(status().isNotFound());
        mvc.perform(delete("/live-card/" + KEY)).andExpect(status().isNotFound());
    }

    @Test
    void somethingThatIsntAKeyIsNotFound() throws Exception {
        mvc.perform(put("/live-card/short").contentType(MediaType.APPLICATION_JSON).content(body(TOKEN, null, null)))
            .andExpect(status().isNotFound());
        verify(service, never()).update(anyString(), any(), any(), any());
    }

    @Test
    void refusedBeforeTheService() throws Exception {
        String[][] bad = {
            { body("not-hex!", null, null), "pushToken" },
            { body(TOKEN, inSeconds(90), null), "readyState" },
            { body(TOKEN, inSeconds(90), "not json"), "readyState" },
            { body(TOKEN, inSeconds(4 * 3600), READY), "restEndsAt" },
            { body(TOKEN, inSeconds(-3600), READY), "restEndsAt" },
            { body(TOKEN, inSeconds(90), "x".repeat(4001)), "readyState" }
        };
        for (String[] b : bad) {
            mvc.perform(put("/live-card/" + KEY).contentType(MediaType.APPLICATION_JSON).content(b[0]))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.errors[0].field").value(b[1]));
        }
        verify(service, never()).update(anyString(), any(), any(), any());
    }

    @Test
    void theCardEndsWithTheKey() throws Exception {
        when(service.end(KEY)).thenReturn(true);
        mvc.perform(delete("/live-card/" + KEY)).andExpect(status().isNoContent());
    }

    @Test
    void otherCardPathsStillNeedALogin() throws Exception {
        mvc.perform(put("/live-card").contentType(MediaType.APPLICATION_JSON).content("{}"))
            .andExpect(status().isUnauthorized());
    }
}
