package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

/* POST /sets/{id}/video/upload-url: the processed video's size and length,
   as the phone made it (SetVideoService checks them against its limits). */
public record VideoUploadRequest(
    @NotNull(message = "bytes is required.") @Positive(message = "bytes must be more than 0.")
    Long bytes,
    @NotNull(message = "durationSeconds is required.") @Positive(message = "durationSeconds must be more than 0.")
    Double durationSeconds
) {}
