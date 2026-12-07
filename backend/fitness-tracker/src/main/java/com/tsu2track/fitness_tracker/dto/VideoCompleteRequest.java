package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.NotNull;

// POST /sets/{id}/video/complete: the upload-url answer's uploadId.
public record VideoCompleteRequest(
    @NotNull(message = "uploadId is required.")
    Long uploadId
) {}
