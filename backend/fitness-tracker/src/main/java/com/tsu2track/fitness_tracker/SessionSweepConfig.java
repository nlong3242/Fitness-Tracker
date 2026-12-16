package com.tsu2track.fitness_tracker;

import java.time.Duration;
import java.time.Instant;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.stereotype.Component;

import com.tsu2track.fitness_tracker.service.EmptySessionSweep;

/* Workouts made at Start and left empty: removed every 10 minutes once
   idle 5 hours (EmptySessionSweep). Off in the tests, which call it
   directly (app.sessions.sweep=false). */
@Configuration
public class SessionSweepConfig {
    private static final Logger log = LoggerFactory.getLogger(SessionSweepConfig.class);

    // Its own thread, so it never waits on the set videos' sweeps or the
    // Lock Screen card's sends.
    @Bean
    ThreadPoolTaskScheduler sessionSweepScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("session-sweep-");
        return scheduler;
    }

    @Component
    @ConditionalOnProperty(name = "app.sessions.sweep", havingValue = "true", matchIfMissing = true)
    static class Sweeper {
        private final EmptySessionSweep sweep;
        private final ThreadPoolTaskScheduler scheduler;

        Sweeper(EmptySessionSweep sweep, @Qualifier("sessionSweepScheduler") ThreadPoolTaskScheduler scheduler) {
            this.sweep = sweep;
            this.scheduler = scheduler;
        }

        @EventListener(ApplicationReadyEvent.class)
        void start() {
            scheduler.scheduleWithFixedDelay(this::run, Instant.now().plus(Duration.ofMinutes(3)), Duration.ofMinutes(10));
        }

        void run() {
            try {
                int removed = sweep.sweep();
                if (removed > 0) log.info("Empty workouts removed: {}", removed);
            } catch (RuntimeException e) {
                log.warn("Empty workout sweep failed: {}", e.toString());
            }
        }
    }
}
