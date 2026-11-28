package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

// No password rules here: a login attempt shouldn't reveal the policy. The
// caps are only against huge values (an email is at most 320 characters).
public record LoginRequest(
    @NotBlank @Size(max = 320) String email,
    @NotBlank @Size(max = 1024) String password
) {}
