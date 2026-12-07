package com.tsu2track.fitness_tracker;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;
import java.util.concurrent.ConcurrentHashMap;

import com.tsu2track.fitness_tracker.service.VideoStorage;

/* R2 in memory, for the tests: put() stands in for the phone's PUT to an
   upload link. failDeletes makes R2 unreachable for deletes. Use it as the
   VideoStorage bean:
     @TestBean VideoStorage storage;  static VideoStorage storage() { return new FakeVideoStorage(); } */
public class FakeVideoStorage implements VideoStorage {
    public final Map<String, VideoStorage.Stored> objects = new ConcurrentHashMap<>();
    public boolean failDeletes;

    // The phone uploading `bytes` to the link for `key`, `age` ago.
    public void put(String key, long bytes, Duration age) {
        objects.put(key, new Stored(key, bytes, Instant.now().minus(age)));
    }

    public void put(String key, long bytes) {
        put(key, bytes, Duration.ZERO);
    }

    // The object key in an upload or download link from uploadUrl/downloadUrl.
    public static String keyOf(String url) {
        String path = URI.create(url).getPath();
        return path.substring(path.indexOf('/', 1) + 1);
    }

    @Override public boolean ready() { return true; }

    @Override
    public URI uploadUrl(String key, Duration valid) {
        return URI.create("https://fake-r2.test/bucket/" + key + "?put&valid=" + valid.toSeconds());
    }

    @Override
    public URI downloadUrl(String key, Duration valid) {
        return URI.create("https://fake-r2.test/bucket/" + key + "?get&valid=" + valid.toSeconds());
    }

    @Override
    public OptionalLong size(String key) {
        Stored object = objects.get(key);
        return object == null ? OptionalLong.empty() : OptionalLong.of(object.bytes());
    }

    @Override
    public void delete(String key) {
        if (failDeletes) throw new IllegalStateException("R2 unreachable");
        objects.remove(key);
    }

    @Override
    public List<Stored> list(String prefix) {
        return new ArrayList<>(objects.values().stream().filter(o -> o.key().startsWith(prefix)).toList());
    }
}
