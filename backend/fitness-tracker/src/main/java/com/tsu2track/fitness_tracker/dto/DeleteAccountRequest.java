package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.NotBlank;

// Deleting the account asks for the password again.
public record DeleteAccountRequest(@NotBlank String password) {}
