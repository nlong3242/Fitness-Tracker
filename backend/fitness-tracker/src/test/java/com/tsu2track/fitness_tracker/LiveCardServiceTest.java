package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ScheduledFuture;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.context.annotation.Import;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.test.context.bean.override.convention.TestBean;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import com.tsu2track.fitness_tracker.security.CurrentUser;
import com.tsu2track.fitness_tracker.service.ApnsSender;
import com.tsu2track.fitness_tracker.service.LiveCardService;

/* The Lock Screen card's server side: a key per card, the rest's end sent
   to Apple once at that time, and nothing sent for a rest that moved,
   stopped or whose card ended. The scheduler and Apple are stand-ins:
   the test runs what's due itself. */
@DataJpaTest
@ExtendWith(LoggedIn.class)
@Import(LiveCardService.class)
class LiveCardServiceTest {
    private static final Instant NOW = Instant.parse("2026-12-07T10:00:00Z");
    private static final String TOKEN = "ab12cd34ef56ab12cd34ef56ab12cd34";
    private static final String READY = "{\"exerciseName\":\"Bench\",\"setLabel\":\"2\"}";

    @Autowired LiveCardService service;
    @Autowired LiveCardRepository cards;
    @Autowired AppUserRepository users;
    @MockitoBean ApnsSender apns;
    @TestBean(name = "liveCardScheduler") TaskScheduler scheduler;
    @TestBean Clock clock;

    // What was handed to the scheduler: the task and its time.
    static final List<Runnable> TASKS = new ArrayList<>();
    static final List<Instant> TIMES = new ArrayList<>();
    static final List<ScheduledFuture<?>> FUTURES = new ArrayList<>();

    @SuppressWarnings("unchecked")
    static TaskScheduler scheduler() {
        TaskScheduler s = mock(TaskScheduler.class);
        when(s.schedule(any(Runnable.class), any(Instant.class))).thenAnswer(call -> {
            TASKS.add(call.getArgument(0));
            TIMES.add(call.getArgument(1));
            ScheduledFuture<Object> f = mock(ScheduledFuture.class);
            FUTURES.add(f);
            return f;
        });
        return s;
    }

    static Clock clock() {
        return Clock.fixed(NOW, java.time.ZoneOffset.UTC);
    }

    @BeforeEach
    void clear() {
        TASKS.clear();
        TIMES.clear();
        FUTURES.clear();
        when(apns.update(anyString(), anyString())).thenReturn(ApnsSender.Result.SENT);
    }

    private Long me() {
        return CurrentUser.id();
    }

    @Test
    void aKeyIsLongAndRandomAndOnlyItsHashIsKept() {
        String key = service.newKey(me());
        assertThat(key).matches("[A-Za-z0-9_-]{43}");
        assertThat(service.newKey(me())).isNotEqualTo(key);
        LiveCard card = cards.findByUserId(me()).orElseThrow();
        assertThat(card.getCardKey()).hasSize(64).doesNotContain(key);
    }

    @Test
    void aNewKeyReplacesTheOldOne() {
        String old = service.newKey(me());
        String key = service.newKey(me());
        assertThat(service.update(old, TOKEN, null, null)).as("the old key").isFalse();
        assertThat(service.update(key, TOKEN, null, null)).isTrue();
        assertThat(cards.findAll()).hasSize(1);
    }

    // Log out everywhere: the card's key stops working and its rest end
    // isn't sent (Refactor Plan 2, S1-04).
    @Test
    void forgottenTheKeyIsNoCardAndNothingIsSent() {
        String key = service.newKey(me());
        assertThat(service.update(key, TOKEN, NOW.plusSeconds(90), READY)).isTrue();

        service.forget(me());

        assertThat(service.update(key, TOKEN, null, null)).isFalse();
        assertThat(cards.findByUserId(me())).isEmpty();
        verify(FUTURES.get(FUTURES.size() - 1)).cancel(false);
        service.forget(me());   // none: fine
    }

    @Test
    void anUnknownKeyIsNoCard() {
        assertThat(service.update("x".repeat(43), TOKEN, NOW, READY)).isFalse();
        assertThat(service.end("x".repeat(43))).isFalse();
    }

    @Test
    void theReadyLookGoesToAppleOnceAtTheRestsEnd() {
        String key = service.newKey(me());
        Instant end = NOW.plusSeconds(90);
        service.update(key, TOKEN, end, READY);

        assertThat(TIMES).containsExactly(end);
        verify(apns, never()).update(anyString(), anyString());
        TASKS.get(0).run();
        verify(apns).update(TOKEN, READY);
        assertThat(cards.findByUserId(me()).orElseThrow().getRestEndsAt()).as("sent: nothing waits").isNull();
    }

    @Test
    void aMovedRestIsSentAtItsNewEndOnly() {
        String key = service.newKey(me());
        service.update(key, TOKEN, NOW.plusSeconds(90), READY);
        service.update(key, null, NOW.plusSeconds(105), READY);   // +15 on the card

        assertThat(TIMES).containsExactly(NOW.plusSeconds(90), NOW.plusSeconds(105));
        verify(FUTURES.get(0)).cancel(false);
        TASKS.get(0).run();   // had it run anyway
        verify(apns, never()).update(anyString(), anyString());
        TASKS.get(1).run();
        verify(apns).update(TOKEN, READY);
    }

    @Test
    void aStoppedRestSendsNothing() {
        String key = service.newKey(me());
        service.update(key, TOKEN, NOW.plusSeconds(90), READY);
        service.update(key, null, null, null);

        verify(FUTURES.get(0)).cancel(false);
        TASKS.get(0).run();
        verify(apns, never()).update(anyString(), anyString());
    }

    @Test
    void anEndedCardSendsNothing() {
        String key = service.newKey(me());
        service.update(key, TOKEN, NOW.plusSeconds(90), READY);
        assertThat(service.end(key)).isTrue();

        TASKS.get(0).run();
        verify(apns, never()).update(anyString(), anyString());
        assertThat(cards.findByUserId(me()).orElseThrow().getPushToken()).isNull();
    }

    @Test
    void withoutAPushTokenYetNothingIsScheduledUntilItComes() {
        String key = service.newKey(me());
        service.update(key, null, NOW.plusSeconds(90), READY);
        assertThat(TASKS).isEmpty();

        service.update(key, TOKEN.toUpperCase(), NOW.plusSeconds(90), READY);
        TASKS.get(0).run();
        verify(apns).update(TOKEN, READY);
    }

    @Test
    void aTokenAppleSaysIsGoneIsForgotten() {
        when(apns.update(anyString(), anyString())).thenReturn(ApnsSender.Result.GONE);
        String key = service.newKey(me());
        service.update(key, TOKEN, NOW.plusSeconds(90), READY);
        TASKS.get(0).run();
        assertThat(cards.findByUserId(me()).orElseThrow().getPushToken()).isNull();
    }

    @Test
    void afterARestartWaitingSendsAreScheduledAgainAndLongOverdueOnesDropped() {
        String key = service.newKey(me());
        service.update(key, TOKEN, NOW.plusSeconds(60), READY);
        AppUser other = LoggedIn.newUser(users);
        LoggedIn.as(other);
        String otherKey = service.newKey(other.getId());
        service.update(otherKey, TOKEN, NOW.minusSeconds(30), READY);
        LiveCard stale = cards.findByUserId(other.getId()).orElseThrow();
        stale.setRestEndsAt(NOW.minus(LiveCardService.TOO_LATE).minusSeconds(1));
        cards.save(stale);
        TASKS.clear();
        TIMES.clear();

        service.resume();

        assertThat(TIMES).containsExactly(NOW.plusSeconds(60));
        assertThat(cards.findByUserId(other.getId()).orElseThrow().getRestEndsAt()).isNull();
    }

}
