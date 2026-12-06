package com.tsu2track.fitness_tracker;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/* The account's Lock Screen card on the iPhone (V33, LiveCardService):
   where to send its "ready" look, and when. Not Owned: the phone's native
   side updates it with the card's key, outside any login. */
@Entity
@Table(name = "live_card")
public class LiveCard {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false, unique = true)
    private Long userId;

    // SHA-256 (hex) of the card's key; the key itself is never stored.
    @Column(name = "card_key", nullable = false, unique = true)
    private String cardKey;

    @Column(name = "push_token")
    private String pushToken;

    @Column(name = "rest_ends_at")
    private Instant restEndsAt;

    @Column(name = "ready_state")
    private String readyState;

    @Column(name = "updated_at")
    private Instant updatedAt;

    public LiveCard() {}

    public LiveCard(Long userId, String cardKey, Instant now) {
        this.userId = userId;
        this.cardKey = cardKey;
        this.updatedAt = now;
    }

    public Long getId() { return id; }
    public Long getUserId() { return userId; }
    public String getCardKey() { return cardKey; }
    public void setCardKey(String cardKey) { this.cardKey = cardKey; }
    public String getPushToken() { return pushToken; }
    public void setPushToken(String pushToken) { this.pushToken = pushToken; }
    public Instant getRestEndsAt() { return restEndsAt; }
    public void setRestEndsAt(Instant restEndsAt) { this.restEndsAt = restEndsAt; }
    public String getReadyState() { return readyState; }
    public void setReadyState(String readyState) { this.readyState = readyState; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
