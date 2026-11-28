package com.tsu2track.fitness_tracker.security;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;

/* "At most `limit` per `period`" for each key (an IP or an account id),
   kept in memory: a restart forgets it, which is fine at this scale.
   A token bucket: a key starts with `limit` tokens, each request takes one,
   and they come back steadily (limit per period), so a burst of `limit` is
   allowed and after that one request every period/limit.
   At most MAX_KEYS keys are kept; when full, keys whose bucket has refilled
   (idle ones) are dropped. */
public final class RateLimiter {

    static final int MAX_KEYS = 50_000;

    private record Bucket(double tokens, long at) {}

    private final int limit;
    private final double tokensPerNano;
    private final LongSupplier nanoTime;
    private final int maxKeys;
    private final Map<String, Bucket> buckets = new ConcurrentHashMap<>();

    public RateLimiter(int limit, Duration period) {
        this(limit, period, System::nanoTime, MAX_KEYS);
    }

    RateLimiter(int limit, Duration period, LongSupplier nanoTime, int maxKeys) {
        if (limit < 1) throw new IllegalArgumentException("limit must be at least 1");
        this.limit = limit;
        this.tokensPerNano = limit / (double) period.toNanos();
        this.nanoTime = nanoTime;
        this.maxKeys = maxKeys;
    }

    /* Takes one request for key: Duration.ZERO when it's allowed, otherwise
       how long until the next one would be. */
    public Duration tryTake(String key) {
        long now = nanoTime.getAsLong();
        if (buckets.size() >= maxKeys && !buckets.containsKey(key)) {
            prune(now);
            // Still full of busy keys (thousands of IPs at once): let new ones
            // through untracked rather than grow without limit.
            if (buckets.size() >= maxKeys) return Duration.ZERO;
        }
        long[] waitNanos = { 0 };
        buckets.compute(key, (k, b) -> {
            double tokens = b == null ? limit : refilled(b, now);
            if (tokens >= 1) return new Bucket(tokens - 1, now);
            waitNanos[0] = (long) Math.ceil((1 - tokens) / tokensPerNano);
            return new Bucket(tokens, now);
        });
        return Duration.ofNanos(waitNanos[0]);
    }

    private double refilled(Bucket b, long now) {
        return Math.min(limit, b.tokens() + (now - b.at()) * tokensPerNano);
    }

    private void prune(long now) {
        buckets.entrySet().removeIf(e -> refilled(e.getValue(), now) >= limit);
    }

    int size() {
        return buckets.size();
    }
}
