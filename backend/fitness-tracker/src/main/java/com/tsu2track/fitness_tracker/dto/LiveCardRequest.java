package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/* The phone's card, as its native side sends it (LiveCardController PUT):
   - pushToken: Apple's address for the card (hex); null keeps the last one;
   - restEndsAt: ms since 1970 when the rest ends, or null for no rest;
   - readyState: the card's look once the rest is over (the app's JSON),
     needed with restEndsAt. */
public record LiveCardRequest(
    @Pattern(regexp = "[0-9a-fA-F]{16,200}", message = "isn't a push token") String pushToken,
    Long restEndsAt,
    @Size(max = 4000, message = "is too long") String readyState
) {}
