package com.tsu2track.fitness_tracker.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.stereotype.Service;

import com.tsu2track.fitness_tracker.LiveCard;
import com.tsu2track.fitness_tracker.LiveCardRepository;

/* The iPhone's Lock Screen card for the workout in progress (Live
   Activity). With the phone locked the app is asleep and can't change the
   card when a rest ends, so the server does: at the rest's end it sends
   Apple (ApnsSender) the card's "ready" look, with Log set.

   - newKey: the logged-in app asks for a key when its card starts; the
     phone's native side then sends the rest with that key (update), as
     the card's −15 / +15 run without the web page and its login. Only the
     key's SHA-256 is kept. A new key replaces the account's old one.
   - update: where the card is (Apple's push token), when the rest ends,
     and the ready look; sent once at that time. No rest: nothing is sent.
   - end: the card's gone; nothing more is sent.

   The sends wait in memory (one per account); after a restart, those
   still to come are scheduled again, and one more than TOO_LATE overdue
   is dropped (the app has long since put the card right itself). */
@Service
public class LiveCardService {
    public static final Duration TOO_LATE = Duration.ofMinutes(10);

    private final LiveCardRepository cards;
    private final ApnsSender apns;
    private final Clock clock;
    private final TaskScheduler scheduler;
    private final SecureRandom random = new SecureRandom();
    private final Map<Long, ScheduledFuture<?>> waiting = new ConcurrentHashMap<>();

    public LiveCardService(LiveCardRepository cards, ApnsSender apns, Clock clock,
            @Qualifier("liveCardScheduler") TaskScheduler scheduler) {
        this.cards = cards;
        this.apns = apns;
        this.clock = clock;
        this.scheduler = scheduler;
    }

    // A new key for the account's card (32 random bytes, base64url).
    public String newKey(Long userId) {
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String key = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        LiveCard card = cards.findByUserId(userId).orElseGet(() -> new LiveCard(userId, null, clock.instant()));
        card.setCardKey(hash(key));
        card.setPushToken(null);
        card.setRestEndsAt(null);
        card.setReadyState(null);
        card.setUpdatedAt(clock.instant());
        cancel(cards.save(card));
        return key;
    }

    /* The card's push token (null keeps the last), rest end (null: none)
       and ready look. False if the key isn't a card's. */
    public boolean update(String key, String pushToken, Instant restEndsAt, String readyState) {
        LiveCard card = find(key);
        if (card == null) return false;
        if (pushToken != null) card.setPushToken(pushToken.toLowerCase());
        card.setRestEndsAt(restEndsAt);
        card.setReadyState(restEndsAt != null ? readyState : null);
        card.setUpdatedAt(clock.instant());
        schedule(cards.save(card));
        return true;
    }

    /* Log out everywhere: the account's card key stops working and nothing
       more is sent (Refactor Plan 2, S1-04). The phone's next card asks for
       a new key once logged in again. */
    public void forget(Long userId) {
        cards.findByUserId(userId).ifPresent(card -> {
            cancel(card);
            cards.delete(card);
        });
    }

    // The card's gone: nothing more is sent. False if the key isn't a card's.
    public boolean end(String key) {
        LiveCard card = find(key);
        if (card == null) return false;
        card.setPushToken(null);
        card.setRestEndsAt(null);
        card.setReadyState(null);
        card.setUpdatedAt(clock.instant());
        cancel(cards.save(card));
        return true;
    }

    // After a start: the sends still to come.
    @EventListener(ApplicationReadyEvent.class)
    public void resume() {
        Instant now = clock.instant();
        for (LiveCard card : cards.findByRestEndsAtIsNotNull()) {
            if (card.getRestEndsAt().isBefore(now.minus(TOO_LATE))) {
                card.setRestEndsAt(null);
                cards.save(card);
            } else {
                schedule(card);
            }
        }
    }

    /* At the rest's end: the ready look goes, if the rest is still the one
       it was scheduled for (not moved, stopped or ended since). */
    void sendIfDue(Long cardId, Instant endsAt) {
        waiting.remove(cardId);
        LiveCard card = cards.findById(cardId).orElse(null);
        if (card == null || card.getRestEndsAt() == null || !card.getRestEndsAt().equals(endsAt)) return;
        if (card.getPushToken() != null && card.getReadyState() != null) {
            if (apns.update(card.getPushToken(), card.getReadyState()) == ApnsSender.Result.GONE) card.setPushToken(null);
        }
        card.setRestEndsAt(null);
        cards.save(card);
    }

    private void schedule(LiveCard card) {
        cancel(card);
        Instant endsAt = card.getRestEndsAt();
        if (endsAt == null || card.getPushToken() == null || card.getReadyState() == null) return;
        Long id = card.getId();
        waiting.put(id, scheduler.schedule(() -> sendIfDue(id, endsAt), endsAt));
    }

    private void cancel(LiveCard card) {
        ScheduledFuture<?> earlier = waiting.remove(card.getId());
        if (earlier != null) earlier.cancel(false);
    }

    private LiveCard find(String key) {
        if (key == null) return null;
        return cards.findByCardKey(hash(key)).orElse(null);
    }

    static String hash(String key) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(key.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
