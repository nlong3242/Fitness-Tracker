package com.tsu2track.fitness_tracker;

import java.time.LocalDate;
import java.util.List;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.format.annotation.DateTimeFormat.ISO;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.tsu2track.fitness_tracker.dto.LogBodyWeightRequest;
import com.tsu2track.fitness_tracker.service.BodyWeightService;
import com.tsu2track.fitness_tracker.validation.DateWindow;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/bodyweight")
public class BodyWeightController {
    private final BodyWeightService bodyWeightService;
    private final DateWindow dateWindow;

    public BodyWeightController(BodyWeightService bodyWeightService, DateWindow dateWindow) {
        this.bodyWeightService = bodyWeightService;
        this.dateWindow = dateWindow;
    }

    // PUT, not POST: the date is the identity, so saving twice is idempotent.
    // Dates are strict ISO (2026-02-30 is a 400, not the 28th) and in DateWindow.
    @PutMapping("/{date}")
    public BodyWeight log(@PathVariable @DateTimeFormat(iso = ISO.DATE) LocalDate date, @Valid @RequestBody LogBodyWeightRequest body) {
        return bodyWeightService.log(dateWindow.check("date", date), body.weightKg());
    }

    // The history page: every weigh-in, oldest first.
    @GetMapping
    public List<BodyWeight> history() {
        return bodyWeightService.history();
    }

    // `today` comes from the client so "latest" follows the phone's local date.
    @GetMapping("/summary")
    public BodyWeightService.Summary summary(@RequestParam @DateTimeFormat(iso = ISO.DATE) LocalDate today) {
        return bodyWeightService.summary(dateWindow.check("today", today));
    }

    @DeleteMapping("/{date}")
    public ResponseEntity<Void> delete(@PathVariable @DateTimeFormat(iso = ISO.DATE) LocalDate date) {
        bodyWeightService.delete(dateWindow.check("date", date));
        return ResponseEntity.noContent().build();
    }
}
