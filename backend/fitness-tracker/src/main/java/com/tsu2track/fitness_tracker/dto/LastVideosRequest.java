package com.tsu2track.fitness_tracker.dto;

import java.util.List;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/* POST /workouts/{id}/last-videos: the live workout's exercises, the set
   ids the phone has a video for (on the phone or backed up; the newest
   MAX_SET_IDS when there are more), and, when resuming, the session being
   resumed (only times before it count). */
public record LastVideosRequest(
    @NotNull(message = "exerciseIds is required.")
    @Size(max = LastVideosRequest.MAX_EXERCISES, message = "At most " + LastVideosRequest.MAX_EXERCISES + " exercises.")
    List<@NotNull Long> exerciseIds,
    @NotNull(message = "setIds is required.")
    @Size(max = LastVideosRequest.MAX_SET_IDS, message = "At most " + LastVideosRequest.MAX_SET_IDS + " set ids.")
    List<@NotNull Long> setIds,
    Long beforeSessionId
) {
    public static final int MAX_EXERCISES = 200;
    public static final int MAX_SET_IDS = 2000;
}
