package com.tsu2track.fitness_tracker;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.jayway.jsonpath.JsonPath;

/* For full-context MockMvc tests (@SpringBootTest @AutoConfigureMockMvc):
   a new account, a request as it, and the id in an answer. Statics, not a
   base class: the tests differ in their annotations, and these keep each
   test's Spring context as it was. */
public final class TestApi {
    private TestApi() {}

    // Signs up a new account (password "password123"). → "Bearer <token>".
    public static String signup(MockMvc mvc, String email) throws Exception {
        String json = mvc.perform(post("/auth/signup").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"" + email + "\", \"password\": \"password123\", \"inviteCode\": \""
                    + TestAuth.INVITE_CODE + "\"}"))
            .andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString();
        return "Bearer " + JsonPath.read(json, "$.token");
    }

    // The request as that account with a JSON body, expecting 200. → the answer.
    public static String send(MockMvc mvc, String bearer, MockHttpServletRequestBuilder request, String body) throws Exception {
        return mvc.perform(request.header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content(body))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
    }

    // An answer's "id".
    public static long id(String json) {
        return ((Number) JsonPath.read(json, "$.id")).longValue();
    }
}
