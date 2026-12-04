package com.tsu2track.fitness_tracker.dto;

import java.util.List;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/* POST /sets/existing: set ids to check, up to MAX_IDS a call (the app's
   video tidy-up sends its set videos' ids in batches of this size). */
public record SetIdsRequest(
    @NotNull(message = "ids is required.")
    @Size(max = SetIdsRequest.MAX_IDS, message = "At most " + SetIdsRequest.MAX_IDS + " ids a call.")
    List<@NotNull Long> ids
) {
    public static final int MAX_IDS = 200;
}
