package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;

/* PUT /profile/side-rest: the one-side rest, its switch and/or its length
   (0:15 to 10:00, like the normal rest). Either may be left out; at least
   one is needed. */
public record SideRestRequest(
    Boolean on,
    @Min(value = Limits.MIN_REST_SECONDS, message = Limits.REST_MESSAGE)
    @Max(value = Limits.MAX_REST_SECONDS, message = Limits.REST_MESSAGE)
    Integer seconds
) {}
