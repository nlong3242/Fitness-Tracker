package com.tsu2track.fitness_tracker.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

// Deleting the account asks for the password again.
public record DeleteAccountRequest(@NotBlank @Size(max = 1024) String password) {}
