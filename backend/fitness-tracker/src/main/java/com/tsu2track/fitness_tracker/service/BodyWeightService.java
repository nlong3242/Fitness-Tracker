package com.tsu2track.fitness_tracker.service;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.ApiFieldException;
import com.tsu2track.fitness_tracker.BodyWeight;
import com.tsu2track.fitness_tracker.BodyWeightRepository;
import com.tsu2track.fitness_tracker.security.CurrentUser;

@Service
public class BodyWeightService {
    static final double MIN_KG = 20;
    static final double MAX_KG = 500;

    private final BodyWeightRepository bodyWeightRepository;

    public BodyWeightService(BodyWeightRepository bodyWeightRepository) {
        this.bodyWeightRepository = bodyWeightRepository;
    }

    // Latest weigh-in on or before `today`, plus the change since the last
    // weigh-in at least a week before it. weekChange is null until there's
    // one that old; latest is null when nothing is logged.
    public record Summary(BodyWeight latest, Double weekChange) {}

    // One weigh-in per day: logging a date again replaces its weight.
    // Stored to one decimal place, like the scale shows it, and checked
    // after that rounding (3-10): 20 to 500 kg, so 0.01 (stored as 0.0),
    // NaN and Infinity are turned away too.
    @Transactional
    public BodyWeight log(LocalDate date, double weightKg) {
        double kg = roundToTenth(weightKg);
        if (!(kg >= MIN_KG && kg <= MAX_KG)) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, "weightKg",
                "Body weight must be between " + (int) MIN_KG + " and " + (int) MAX_KG + " kg.");
        }
        BodyWeight entry = bodyWeightRepository.findByUserIdAndDate(CurrentUser.id(), date)
            .orElseGet(() -> new BodyWeight(date, null));
        entry.setWeightKg(kg);
        return bodyWeightRepository.save(entry);
    }

    // Every weigh-in, oldest first (one a day at most, so this stays small).
    public List<BodyWeight> history() {
        return bodyWeightRepository.findByUserIdOrderByDateAsc(CurrentUser.id());
    }

    public Summary summary(LocalDate today) {
        Optional<BodyWeight> latest = bodyWeightRepository.findFirstByUserIdAndDateLessThanEqualOrderByDateDesc(CurrentUser.id(), today);
        if (latest.isEmpty()) return new Summary(null, null);
        Double weekChange = bodyWeightRepository
            .findFirstByUserIdAndDateLessThanEqualOrderByDateDesc(CurrentUser.id(), latest.get().getDate().minusDays(7))
            .map(before -> roundToTenth(latest.get().getWeightKg() - before.getWeightKg()))
            .orElse(null);
        return new Summary(latest.get(), weekChange);
    }

    @Transactional
    public void delete(LocalDate date) {
        if (bodyWeightRepository.deleteByUserIdAndDate(CurrentUser.id(), date) == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No weigh-in on " + date);
        }
    }

    private static double roundToTenth(double kg) {
        return Math.round(kg * 10) / 10.0;
    }
}
