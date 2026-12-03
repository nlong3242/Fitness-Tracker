package com.tsu2track.fitness_tracker;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.security.CurrentUser;

public interface WorkoutRepository extends JpaRepository<Workout, Long> {
    List<Workout> findByUserIdOrderByIdAsc(Long userId);
    Optional<Workout> findByIdAndUserId(Long id, Long userId);

    // The logged-in account's workout. Another account's is "not found",
    // same as a missing one: a 404 "Workout not found".
    default Workout findOwned(Long id) {
        return findByIdAndUserId(id, CurrentUser.id())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Workout not found"));
    }
}
