package com.tsu2track.fitness_tracker;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface AuthTokenRepository extends JpaRepository<AuthToken, Long> {
    Optional<AuthToken> findByTokenHash(String tokenHash);
    long deleteByTokenHash(String tokenHash);
    long deleteByUserIdAndLastUsedAtBefore(Long userId, LocalDateTime cutoff);
    long deleteByUserId(Long userId);

    // An account's tokens, most recently used first.
    List<AuthToken> findByUserIdOrderByLastUsedAtDescIdDesc(Long userId);
    long deleteByUserIdAndTokenHashNot(Long userId, String tokenHash);
}
