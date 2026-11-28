package com.tsu2track.fitness_tracker.security;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/* Wrong-password counters behind the lockout (AuthService): `max` wrong
   passwords for a key lock it for `lockout`. Kept in memory.
   - An attempt is counted before its password is checked, in one atomic
     step (tryStart), so a burst of parallel requests gets at most `max`
     checks, not one per request that slipped in before the first failed.
   - Every tryStart must end in exactly one of failed, succeeded or
     abandoned.
   - An active lock is never overwritten or shortened.
   - A count with no attempt for `lockout` is forgotten, and an ended lock
     starts the count again.
   - At most MAX_KEYS keys; when full, forgotten counts and ended locks go
     first, then counts below a lock. If it's still full (all locked), a
     new key goes uncounted rather than grow the map without limit; the
     per-IP rate limit still applies to it. */
public final class FailedAttempts {

    static final int MAX_KEYS = 50_000;

    // attempts: started and not succeeded, including ones still being checked.
    private record Count(int attempts, LocalDateTime lockedUntil, LocalDateTime last) {}

    private final int max;
    private final Duration lockout;
    private final int maxKeys;
    private final Map<String, Count> counts = new ConcurrentHashMap<>();

    public FailedAttempts(int max, Duration lockout) {
        this(max, lockout, MAX_KEYS);
    }

    FailedAttempts(int max, Duration lockout, int maxKeys) {
        this.max = max;
        this.lockout = lockout;
        this.maxKeys = maxKeys;
    }

    /* Counts one attempt for key, before its password is checked. Empty when
       it may go ahead, otherwise the time left before it may. */
    public Optional<Duration> tryStart(String key, LocalDateTime now) {
        if (counts.size() >= maxKeys && !counts.containsKey(key)) {
            prune(now);
            if (counts.size() >= maxKeys) return Optional.empty();
        }
        Duration[] refused = { null };
        counts.compute(key, (k, c) -> {
            if (c != null && isLocked(c, now)) {
                refused[0] = Duration.between(now, c.lockedUntil());
                return c;
            }
            if (c == null || isOver(c, now)) c = new Count(0, null, now);
            if (c.attempts() >= max) {
                // The last allowed attempts are still being checked: if
                // they all fail, the last one sets the lock.
                refused[0] = lockout;
                return c;
            }
            return new Count(c.attempts() + 1, null, now);
        });
        return Optional.ofNullable(refused[0]);
    }

    // The password was wrong: at `max`, the key is locked.
    public void failed(String key, LocalDateTime now) {
        counts.computeIfPresent(key, (k, c) -> {
            if (isLocked(c, now)) return c;
            return new Count(c.attempts(), c.attempts() >= max ? now.plus(lockout) : null, now);
        });
    }

    // The password was right: the count starts again.
    public void succeeded(String key) {
        counts.remove(key);
    }

    // Started but never checked (another counter refused it, or an error).
    public void abandoned(String key) {
        counts.computeIfPresent(key, (k, c) -> {
            if (c.lockedUntil() != null) return c;
            return c.attempts() <= 1 ? null : new Count(c.attempts() - 1, null, c.last());
        });
    }

    private boolean isLocked(Count c, LocalDateTime now) {
        return c.lockedUntil() != null && now.isBefore(c.lockedUntil());
    }

    // A lock that has ended, or a count with no attempt for `lockout`.
    private boolean isOver(Count c, LocalDateTime now) {
        return c.lockedUntil() != null ? !now.isBefore(c.lockedUntil()) : !now.isBefore(c.last().plus(lockout));
    }

    private void prune(LocalDateTime now) {
        counts.values().removeIf(c -> isOver(c, now));
        if (counts.size() >= maxKeys) counts.values().removeIf(c -> c.lockedUntil() == null);
    }

    int size() {
        return counts.size();
    }
}
