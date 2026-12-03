package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.util.List;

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

/* Finishing ticks the workout off on the calendar when the app asks
   (POST /sessions/{id}/finish with syncCalendar, SessionFinishService
   completeOnCalendar), in the one request: the plan it was started from,
   the day's plan for that workout, a repeat rule's unsaved day, or a new
   Done entry. Without syncCalendar (an older app, which does it itself
   afterwards) the calendar is left alone. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class FinishCalendarWebTest {

    @Autowired MockMvc mvc;
    @Autowired ScheduledWorkoutRepository scheduledWorkoutRepository;

    private String bearer;
    private long lower;
    private long squat;
    private final LocalDate today = LocalDate.now();

    @BeforeEach
    void setUp() throws Exception {
        bearer = signup("finish-calendar@example.com");
        lower = id(send(post("/workouts"), "{\"name\": \"Lower\"}"));
        squat = id(send(post("/exercises"), "{\"name\": \"Squat\", \"category\": \"LEGS\"}"));
    }

    @Test
    void withoutSyncCalendarTheCalendarIsLeftAlone() throws Exception {
        long session = logged();
        send(post("/sessions/" + session + "/finish"), "{}");

        assertThat(entries()).isEmpty();
    }

    @Test
    void notPlannedANewDoneEntry() throws Exception {
        long session = logged();
        finish(session, "{\"syncCalendar\": true}");

        List<ScheduledWorkout> all = entries();
        assertThat(all).hasSize(1);
        assertDone(all.get(0), session);
        assertThat(all.get(0).getDate()).isEqualTo(today);
        assertThat(all.get(0).getRepeatDate()).isNull();
    }

    @Test
    void startedFromAPlanThatPlanIsDone() throws Exception {
        long plan = plan(today);
        long session = logged();
        finish(session, "{\"syncCalendar\": true, \"scheduledWorkoutId\": " + plan + "}");

        assertThat(entries()).hasSize(1);
        assertDone(scheduledWorkoutRepository.findById(plan).orElseThrow(), session);
    }

    @Test
    void thePlanGoneSinceAsIfNotStartedFromOne() throws Exception {
        long session = logged();
        finish(session, "{\"syncCalendar\": true, \"scheduledWorkoutId\": 999999}");

        List<ScheduledWorkout> all = entries();
        assertThat(all).hasSize(1);
        assertDone(all.get(0), session);
    }

    @Test
    void theDaysPlanIsDoneEvenNotStartedFromIt() throws Exception {
        long plan = plan(today);
        long session = logged();
        finish(session, "{\"syncCalendar\": true}");

        assertThat(entries()).hasSize(1);
        assertDone(scheduledWorkoutRepository.findById(plan).orElseThrow(), session);
    }

    @Test
    void aRepeatRulesUnsavedDayIsSavedDone() throws Exception {
        mvc.perform(put("/workouts/" + lower + "/repeat?today=" + today).header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"everyDays\": 1, \"startDate\": \"" + today + "\"}"))
            .andExpect(status().isOk());
        long session = logged();
        finish(session, "{\"syncCalendar\": true}");

        List<ScheduledWorkout> all = entries();
        assertThat(all).hasSize(1);
        assertDone(all.get(0), session);
        assertThat(all.get(0).getRepeatDate()).isEqualTo(today);
        // The rule no longer draws the day as still to do.
        String day = mvc.perform(get("/scheduled-workouts/by-date/" + today).header("Authorization", bearer))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        List<String> statuses = JsonPath.read(day, "$[*].status");
        assertThat(statuses).containsExactly("COMPLETED");
    }

    @Test
    void theSameWorkoutTwiceADayGetsTwoDoneEntries() throws Exception {
        long first = logged();
        finish(first, "{\"syncCalendar\": true}");
        long second = logged();
        finish(second, "{\"syncCalendar\": true}");

        List<ScheduledWorkout> all = entries();
        assertThat(all).hasSize(2);
        assertThat(all).extracting(ScheduledWorkout::getSessionId).containsExactlyInAnyOrder(first, second);
    }

    @Test
    void finishingTwiceTicksItOffOnce() throws Exception {
        long session = logged();
        finish(session, "{\"syncCalendar\": true}");
        finish(session, "{\"syncCalendar\": true}");

        assertThat(entries()).hasSize(1);
    }

    @Test
    void withExactExercisesToo() throws Exception {
        long session = logged();
        finish(session, "{\"syncCalendar\": true, \"exerciseIds\": [" + squat + "], \"updateWorkout\": false}");

        List<ScheduledWorkout> all = entries();
        assertThat(all).hasSize(1);
        assertDone(all.get(0), session);
    }

    // --- helpers ---

    private long logged() throws Exception {
        long session = id(send(post("/workouts/" + lower + "/sessions"), "{}"));
        send(post("/sessions/" + session + "/sets?exerciseId=" + squat), "{\"weight\": 100, \"reps\": 5}");
        return session;
    }

    private void finish(long session, String body) throws Exception {
        send(post("/sessions/" + session + "/finish"), body);
        scheduledWorkoutRepository.flush();
    }

    private long plan(LocalDate date) throws Exception {
        return id(send(post("/scheduled-workouts"), "{\"date\": \"" + date + "\", \"workoutId\": " + lower + "}"));
    }

    private List<ScheduledWorkout> entries() {
        return scheduledWorkoutRepository.findByWorkout_Id(lower);
    }

    private static void assertDone(ScheduledWorkout entry, long session) {
        assertThat(entry.getStatus()).isEqualTo(ScheduleStatus.COMPLETED);
        assertThat(entry.getSessionId()).isEqualTo(session);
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
