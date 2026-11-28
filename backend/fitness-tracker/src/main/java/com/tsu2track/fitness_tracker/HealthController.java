package com.tsu2track.fitness_tracker;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

// For the host's health check (Railway, the Dockerfile): open, no token, no
// database. A 200 means the app is up and answering.
@RestController
public class HealthController {

    @GetMapping(value = "/health", produces = MediaType.TEXT_PLAIN_VALUE)
    public String health() {
        return "ok";
    }
}
