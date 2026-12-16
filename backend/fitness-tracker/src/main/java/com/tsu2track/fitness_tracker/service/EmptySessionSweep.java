package com.tsu2track.fitness_tracker.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionRepository;

/* The backstop for workouts made at Start and never used: one in progress
   with no sets and nothing done for IDLE_END goes, any account's. The
   app's own auto-end (autoEnd.js) does the same, but only while it's open
   somewhere: a lost phone, a deleted app or a web app used once would
   otherwise leave it open, and every Start elsewhere would ask about it.
   Workouts with sets are left to the app, which needs today's exercise
   list to finish them. Run every 10 minutes (SessionSweepConfig). */
@Service
public class EmptySessionSweep {
    private static final Logger log = LoggerFactory.getLogger(EmptySessionSweep.class);

    // The app's IDLE_END_MS (frontend/src/utils/reminders.js).
    static final Duration IDLE_END = Duration.ofHours(5);

    private final SessionRepository sessionRepository;
    private final ExerciseSetRepository exerciseSetRepository;
    private final SessionCleanup cleanup;
    private final TransactionTemplate transaction;
    private final Clock clock;

    public EmptySessionSweep(SessionRepository sessionRepository, ExerciseSetRepository exerciseSetRepository,
                             SessionCleanup cleanup, PlatformTransactionManager transactions, Clock clock) {
        this.sessionRepository = sessionRepository;
        this.exerciseSetRepository = exerciseSetRepository;
        this.cleanup = cleanup;
        this.transaction = new TransactionTemplate(transactions);
        this.clock = clock;
    }

    /* Removes them, each in its own transaction (one failing, say a set
       logged into it just then, leaves the rest to go). The number removed. */
    public int sweep() {
        Instant before = Instant.now(clock).minus(IDLE_END);
        int removed = 0;
        for (Long id : sessionRepository.findEmptyOpenIdsIdleSince(before)) {
            try {
                if (Boolean.TRUE.equals(transaction.execute(status -> removeIfStillEmpty(id, before)))) removed++;
            } catch (RuntimeException e) {
                log.warn("Empty workout {} not removed: {}", id, e.toString());
            }
        }
        return removed;
    }

    // Looked at again inside the transaction: a set may have come since.
    private boolean removeIfStillEmpty(Long id, Instant before) {
        Session session = sessionRepository.findById(id).orElse(null);
        if (session == null || session.isFinished() || session.getLastActivityAt() == null
            || !session.getLastActivityAt().isBefore(before) || exerciseSetRepository.existsBySession_Id(id)) {
            return false;
        }
        Long userId = session.getUserId();
        cleanup.removeEmptiedSession(id);
        sessionRepository.flush();
        // A type change waiting on this workout takes effect.
        cleanup.applyPendingLogTypes(userId);
        return true;
    }
}
