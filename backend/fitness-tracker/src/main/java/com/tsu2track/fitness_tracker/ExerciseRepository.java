package com.tsu2track.fitness_tracker;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.security.CurrentUser;

public interface ExerciseRepository extends JpaRepository<Exercise, Long> {
    List<Exercise> findByUserIdAndDeletedFalseOrderByNameAsc(Long userId);
    Optional<Exercise> findByIdAndUserId(Long id, Long userId);

    List<Exercise> findByBuiltInTrueAndDeletedFalseOrderByNameAsc();
    List<Exercise> findByBuiltInTrue();

    List<Exercise> findByUserIdAndPendingLogTypeIsNotNull(Long userId);
    List<Exercise> findByBuiltInTrueAndPendingLogTypeIsNotNull();

    // What an account can use (add to workouts, log, look at): its own
    // exercises and the built-in ones. Changing one needs findByIdAndUserId.
    String USABLE = "(e.userId = :userId OR e.builtIn = true)";

    @Query("SELECT e FROM Exercise e WHERE e.id = :id AND " + USABLE)
    Optional<Exercise> findUsable(@Param("id") Long id, @Param("userId") Long userId);

    // The same for several at once (deleted ones included).
    @Query("SELECT e FROM Exercise e WHERE e.id IN :ids AND " + USABLE)
    List<Exercise> findAllUsable(@Param("ids") Collection<Long> ids, @Param("userId") Long userId);

    // An exercise the logged-in account can use, deleted ones included (their
    // history still shows). Another account's is a 404 "Exercise not found",
    // same as a missing one.
    default Exercise findUsable(Long id) {
        return findUsable(id, CurrentUser.id())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Exercise not found"));
    }

    // The same, but a deleted one is "not found" too: for adding or logging.
    default Exercise findUsableNotDeleted(Long id) {
        return findUsable(id, CurrentUser.id())
            .filter(e -> !e.isDeleted())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Exercise not found"));
    }
}
