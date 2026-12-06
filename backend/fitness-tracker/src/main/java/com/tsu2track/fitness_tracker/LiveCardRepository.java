package com.tsu2track.fitness_tracker;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface LiveCardRepository extends JpaRepository<LiveCard, Long> {
    Optional<LiveCard> findByUserId(Long userId);
    Optional<LiveCard> findByCardKey(String cardKeyHash);
    // Rests still waiting to be sent (after a restart).
    List<LiveCard> findByRestEndsAtIsNotNull();
}
