package com.tsu2track.fitness_tracker.service;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.OptionalLong;

/* Where set videos are kept: R2Storage on a server with the R2 keys; the
   tests use an in-memory one. Every call but the links may fail on the
   network (an unchecked exception); the callers try again later. */
public interface VideoStorage {
    // False: backup isn't set up on this server (no keys), and the
    // endpoints say so (503) rather than handing out links that can't work.
    boolean ready();

    // A link the phone PUTs the file to, and one it GETs it from.
    URI uploadUrl(String key, Duration valid);
    URI downloadUrl(String key, Duration valid);

    // The object's size, or empty when there's none.
    OptionalLong size(String key);

    // Gone afterwards (an object already gone is fine).
    void delete(String key);

    // Every object under the prefix, for the sweep.
    List<Stored> list(String prefix);

    record Stored(String key, long bytes, Instant modified) {}

    // No keys configured: nothing works, ready() says so.
    VideoStorage OFF = new VideoStorage() {
        @Override public boolean ready() { return false; }
        @Override public URI uploadUrl(String key, Duration valid) { throw off(); }
        @Override public URI downloadUrl(String key, Duration valid) { throw off(); }
        @Override public OptionalLong size(String key) { throw off(); }
        @Override public void delete(String key) { throw off(); }
        @Override public List<Stored> list(String prefix) { throw off(); }
        private IllegalStateException off() { return new IllegalStateException("Set video storage isn't configured"); }
    };
}
