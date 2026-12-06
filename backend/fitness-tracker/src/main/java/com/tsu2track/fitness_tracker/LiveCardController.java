package com.tsu2track.fitness_tracker;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.tsu2track.fitness_tracker.dto.LiveCardRequest;
import com.tsu2track.fitness_tracker.security.CurrentUser;
import com.tsu2track.fitness_tracker.service.LiveCardService;

import jakarta.validation.Valid;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

/* The iPhone's Lock Screen card (LiveCardService):
   - POST /live-card (logged in) → { key }: a key for the account's card.
   - PUT /live-card/{key} { pushToken, restEndsAt, readyState }: the rest
     and where to send its end; open with the key (the phone's native side
     sends it while the web page, and its login, sleep). 404: no such key.
   - DELETE /live-card/{key}: the card's gone. */
@RestController
@RequestMapping("/live-card")
public class LiveCardController {
    // A rest ends at most this far ahead (the longest is 10 min, + moves).
    static final Duration FURTHEST = Duration.ofHours(3);
    static final String KEY = "[A-Za-z0-9_-]{43}";

    private final LiveCardService service;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    public LiveCardController(LiveCardService service, ObjectMapper objectMapper, Clock clock) {
        this.service = service;
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    @PostMapping
    public Map<String, String> newKey() {
        return Map.of("key", service.newKey(CurrentUser.id()));
    }

    @PutMapping("/{key:" + KEY + "}")
    public ResponseEntity<Void> update(@PathVariable String key, @Valid @RequestBody LiveCardRequest body) {
        Instant endsAt = body.restEndsAt() == null ? null : Instant.ofEpochMilli(body.restEndsAt());
        if (endsAt != null) {
            Instant now = clock.instant();
            if (endsAt.isAfter(now.plus(FURTHEST)) || endsAt.isBefore(now.minus(LiveCardService.TOO_LATE))) {
                throw new ApiFieldException(HttpStatus.BAD_REQUEST, "restEndsAt", "isn't a rest in progress");
            }
            if (body.readyState() == null || !isJsonObject(body.readyState())) {
                throw new ApiFieldException(HttpStatus.BAD_REQUEST, "readyState", "is needed with a rest, as the card's JSON");
            }
        }
        boolean found = service.update(key, body.pushToken(), endsAt, body.readyState());
        return found ? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
    }

    @DeleteMapping("/{key:" + KEY + "}")
    public ResponseEntity<Void> end(@PathVariable String key) {
        return service.end(key) ? ResponseEntity.noContent().build() : ResponseEntity.notFound().build();
    }

    private boolean isJsonObject(String text) {
        try {
            return objectMapper.readTree(text).isObject();
        } catch (JacksonException e) {
            return false;
        }
    }
}
