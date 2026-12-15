package com.tsu2track.fitness_tracker.service;

import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;
import java.util.Set;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* Set videos backed up to R2 (Set Video Sync Plan, "Backup to R2"). The
   phone's copy stays the main one; this is the copy another phone can
   download. The video never passes through this server: the phone gets a
   short-lived upload link, PUTs the file to R2, then says it's done.

   1. upload-url: checks the set is the account's, the size (≤ 80 MB) and
      length (≤ 2:00), makes room under the 3 GB an account may keep
      (deleting its oldest backed-up videos), and hands out a link valid
      for 6 hours (a phone set to back up on Wi-Fi only may wait that
      long for Wi-Fi before the upload starts). A row is kept for it (not uploaded yet).
   2. complete: checks the object is there and not too big, marks it
      uploaded, and deletes the set's earlier video if it had one.
   3. download-url: a link valid for 15 minutes.
   4. delete: the set's video goes at once.

   Every other way a set goes (deleting it, its workout, Reset exercise,
   the account) is covered by the sweep (SetVideoSweeper, every 10
   minutes): the video of a set that's gone is deleted, as is a link never
   used within a day. Nightly, objects in R2 with no row are deleted too.
   An object is always deleted before its row, so a failed delete is tried
   again next time rather than forgotten. */
@Service
public class SetVideoService {
    private static final Logger log = LoggerFactory.getLogger(SetVideoService.class);

    public static final long MAX_BYTES = 80L * 1024 * 1024;
    private static final String TOO_BIG = "A set's video can be at most 80 MB.";
    // 2:00 plus a second for rounding in the phone's length.
    public static final double MAX_SECONDS = 121;
    // 3 GB as the app shows it (formatBytes counts in 1000s).
    public static final long CAP_BYTES = 3_000_000_000L;
    static final Duration UPLOAD_VALID = Duration.ofHours(6);
    static final Duration DOWNLOAD_VALID = Duration.ofMinutes(15);
    // An upload link not completed in this long is given up on.
    static final Duration PENDING_KEPT = Duration.ofDays(1);
    // An object with no row younger than this may be an upload in flight.
    static final Duration STRAY_AGE = Duration.ofHours(1);
    static final String PREFIX = "set-videos/";

    public record UploadLink(long uploadId, String url, Instant expiresAt) {}
    public record Video(long setId, long bytes, double durationSeconds, Instant uploadedAt) {}
    public record DownloadLink(String url, Instant expiresAt, long bytes) {}
    // available: whether this server can back videos up at all (R2 set up).
    public record Listing(List<Video> videos, long totalBytes, long capBytes, boolean available) {}


    private record Row(long id, long userId, long setId, String key, long bytes, double durationSeconds,
                       Instant uploadedAt) {}

    private final JdbcTemplate jdbc;
    private final VideoStorage storage;
    private final ExerciseSetRepository sets;
    private final Clock clock;

    public SetVideoService(JdbcTemplate jdbc, VideoStorage storage, ExerciseSetRepository sets, Clock clock) {
        this.jdbc = jdbc;
        this.storage = storage;
        this.sets = sets;
        this.clock = clock;
    }

    public UploadLink uploadUrl(long setId, long bytes, double durationSeconds) {
        requireReady();
        long userId = CurrentUser.id();
        requireOwnedSet(setId, userId);
        if (bytes > MAX_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, TOO_BIG);
        }
        if (durationSeconds > MAX_SECONDS) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A set's video can be at most 2 minutes.");
        }
        // An earlier link for this set that wasn't used is dropped.
        for (Row row : rows("user_id = ? and set_id = ? and uploaded_at is null", userId, setId)) remove(row);
        makeRoom(userId, setId, bytes);

        String key = PREFIX + "u" + userId + "/s" + setId + "/" + UUID.randomUUID() + ".mov";
        Instant now = clock.instant();
        GeneratedKeyHolder id = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            PreparedStatement insert = connection.prepareStatement(
                "insert into set_video (user_id, set_id, object_key, bytes, duration_seconds, created_at) values (?, ?, ?, ?, ?, ?)",
                new String[] { "id" });
            insert.setLong(1, userId);
            insert.setLong(2, setId);
            insert.setString(3, key);
            insert.setLong(4, bytes);
            insert.setDouble(5, durationSeconds);
            insert.setTimestamp(6, Timestamp.from(now));
            return insert;
        }, id);
        return new UploadLink(id.getKey().longValue(), storage.uploadUrl(key, UPLOAD_VALID).toString(),
            now.plus(UPLOAD_VALID));
    }

    public Video complete(long setId, long uploadId) {
        requireReady();
        long userId = CurrentUser.id();
        Row row = rows("id = ? and user_id = ? and set_id = ?", uploadId, userId, setId).stream().findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "No such upload"));
        if (row.uploadedAt() != null) return video(row);
        requireOwnedSet(setId, userId);

        OptionalLong size = storage.size(row.key());
        if (size.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The video hasn't been uploaded.");
        }
        if (size.getAsLong() > MAX_BYTES) {
            remove(row);
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, TOO_BIG);
        }
        Instant now = clock.instant();
        jdbc.update("update set_video set uploaded_at = ?, bytes = ? where id = ?",
            Timestamp.from(now), size.getAsLong(), row.id());
        // The set's earlier video, replaced by this one.
        for (Row old : rows("user_id = ? and set_id = ? and uploaded_at is not null and id <> ?", userId, setId, row.id())) remove(old);
        makeRoom(userId, setId, size.getAsLong());
        return new Video(setId, size.getAsLong(), row.durationSeconds(), now);
    }

    public DownloadLink downloadUrl(long setId) {
        requireReady();
        long userId = CurrentUser.id();
        requireOwnedSet(setId, userId);
        Row row = rows("user_id = ? and set_id = ? and uploaded_at is not null", userId, setId).stream().findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "This set's video isn't backed up."));
        return new DownloadLink(storage.downloadUrl(row.key(), DOWNLOAD_VALID).toString(),
            clock.instant().plus(DOWNLOAD_VALID), row.bytes());
    }

    // The set's video (and any upload under way) goes now. Nothing stored
    // on a server without R2 means nothing to delete.
    public void delete(long setId) {
        if (!storage.ready()) return;
        for (Row row : rows("user_id = ? and set_id = ?", CurrentUser.id(), setId)) remove(row);
    }

    /* Deleting the account (AccountService, which then deletes the rows):
       its objects in R2 go now. One that can't be deleted is left to the
       nightly sweep, as an object with no row; the account still goes. */
    public void deleteAllOf(long userId) {
        if (!storage.ready()) return;
        for (Row row : rows("user_id = ?", userId)) {
            try {
                storage.delete(row.key());
            } catch (RuntimeException e) {
                log.warn("Set video {} of a deleted account left for the sweep: {}", row.key(), e.toString());
            }
        }
    }

    // The account's backed-up videos (of sets that still exist), oldest first.
    public Listing list() {
        long userId = CurrentUser.id();
        List<Video> videos = rows("user_id = ? and uploaded_at is not null"
            + " and exists (select 1 from exercise_set s where s.id = set_video.set_id)", userId)
            .stream().map(SetVideoService::video).toList();
        return new Listing(videos, videos.stream().mapToLong(Video::bytes).sum(), CAP_BYTES, storage.ready());
    }

    /* Videos of sets that are gone, and upload links not used within a
       day. A delete that fails is left for next time. */
    public int sweepVideos() {
        if (!storage.ready()) return 0;
        Instant stale = clock.instant().minus(PENDING_KEPT);
        int removed = 0;
        for (Row row : rows("not exists (select 1 from exercise_set s where s.id = set_video.set_id)"
                + " or (uploaded_at is null and created_at < ?)", Timestamp.from(stale))) {
            try {
                remove(row);
                removed++;
            } catch (RuntimeException e) {
                log.warn("Set video {} couldn't be deleted, trying again later: {}", row.key(), e.toString());
            }
        }
        return removed;
    }

    /* Objects in R2 with no row (an upload after its row went, say), and
       backed-up videos whose object isn't the one complete checked: the
       upload link still works for its 6 hours afterwards, so a file of
       another size (or over MAX_BYTES) put there then goes with its row,
       or it would sit outside the size limit and the 3 GB cap for good. */
    public int sweepStray() {
        if (!storage.ready()) return 0;
        Set<String> known = new HashSet<>(jdbc.queryForList("select object_key from set_video", String.class));
        Map<String, Row> uploaded = new HashMap<>();
        for (Row row : rows("uploaded_at is not null")) uploaded.put(row.key(), row);
        Instant young = clock.instant().minus(STRAY_AGE);
        int removed = 0;
        for (VideoStorage.Stored object : storage.list(PREFIX)) {
            Row row = uploaded.get(object.key());
            if (row != null && (object.bytes() != row.bytes() || object.bytes() > MAX_BYTES)) {
                try {
                    remove(row);
                    removed++;
                } catch (RuntimeException e) {
                    log.warn("Replaced set video {} couldn't be deleted: {}", object.key(), e.toString());
                }
                continue;
            }
            if (known.contains(object.key()) || object.modified().isAfter(young)) continue;
            try {
                storage.delete(object.key());
                removed++;
            } catch (RuntimeException e) {
                log.warn("Stray set video {} couldn't be deleted: {}", object.key(), e.toString());
            }
        }
        return removed;
    }

    /* Keeps the account under CAP_BYTES with `incoming` bytes for setId
       (whose own earlier video it replaces, so isn't counted): its oldest
       backed-up videos go first. */
    private void makeRoom(long userId, long setId, long incoming) {
        List<Row> others = rows("user_id = ? and uploaded_at is not null and set_id <> ? order by uploaded_at, id",
            userId, setId);
        long total = incoming + others.stream().mapToLong(Row::bytes).sum();
        for (Row oldest : others) {
            if (total <= CAP_BYTES) break;
            remove(oldest);
            total -= oldest.bytes();
        }
    }

    // The object, then the row: a failed delete throws and keeps the row.
    private void remove(Row row) {
        storage.delete(row.key());
        jdbc.update("delete from set_video where id = ?", row.id());
    }

    private void requireReady() {
        if (!storage.ready()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Video backup isn't set up on this server.");
        }
    }

    // 404 for a set that isn't this account's (or is gone), as elsewhere.
    private void requireOwnedSet(long setId, long userId) {
        if (sets.findOwnedIds(List.of(setId), userId).isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Set not found");
        }
    }

    private List<Row> rows(String where, Object... args) {
        return jdbc.query("select * from set_video where " + where, SetVideoService::row, args);
    }

    private static Row row(ResultSet rs, int i) throws SQLException {
        Timestamp uploaded = rs.getTimestamp("uploaded_at");
        return new Row(rs.getLong("id"), rs.getLong("user_id"), rs.getLong("set_id"), rs.getString("object_key"),
            rs.getLong("bytes"), rs.getDouble("duration_seconds"), uploaded == null ? null : uploaded.toInstant());
    }

    private static Video video(Row row) {
        return new Video(row.setId(), row.bytes(), row.durationSeconds(), row.uploadedAt());
    }
}
