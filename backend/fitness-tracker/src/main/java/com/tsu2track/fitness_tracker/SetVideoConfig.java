package com.tsu2track.fitness_tracker;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.scheduling.support.CronTrigger;
import org.springframework.stereotype.Component;

import com.tsu2track.fitness_tracker.service.R2Storage;
import com.tsu2track.fitness_tracker.service.SetVideoService;
import com.tsu2track.fitness_tracker.service.VideoStorage;

/* Set video backup's storage: R2 when all four of its settings are given
   (Railway's R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
   R2_BUCKET), otherwise off, and backup answers 503. */
@Configuration
public class SetVideoConfig {
    private static final Logger log = LoggerFactory.getLogger(SetVideoConfig.class);

    @Bean
    VideoStorage videoStorage(@Value("${app.r2.account-id:}") String accountId,
                              @Value("${app.r2.access-key-id:}") String accessKeyId,
                              @Value("${app.r2.secret-access-key:}") String secretAccessKey,
                              @Value("${app.r2.bucket:}") String bucket,
                              Clock clock) {
        if (accountId.isBlank() || accessKeyId.isBlank() || secretAccessKey.isBlank() || bucket.isBlank()) {
            log.info("Set video backup is off: the R2 settings aren't all given");
            return VideoStorage.OFF;
        }
        return new R2Storage(accountId.trim(), accessKeyId.trim(), secretAccessKey.trim(), bucket.trim(), clock);
    }

    // The sweeps' own thread, so a slow call to R2 never holds up the
    // Lock Screen card's sends (liveCardScheduler).
    @Bean
    ThreadPoolTaskScheduler setVideoScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("set-video-");
        return scheduler;
    }

    /* The sweeps (SetVideoService): videos of sets that are gone every 10
       minutes, objects with no row nightly. Off in the tests, which call
       them directly (app.set-videos.sweep=false). */
    @Component
    @ConditionalOnProperty(name = "app.set-videos.sweep", havingValue = "true", matchIfMissing = true)
    static class Sweeper {
        private final SetVideoService service;
        private final ThreadPoolTaskScheduler scheduler;

        Sweeper(SetVideoService service, @Qualifier("setVideoScheduler") ThreadPoolTaskScheduler scheduler) {
            this.service = service;
            this.scheduler = scheduler;
        }

        @EventListener(ApplicationReadyEvent.class)
        void start() {
            scheduler.scheduleWithFixedDelay(this::videos, Instant.now().plus(Duration.ofMinutes(2)), Duration.ofMinutes(10));
            scheduler.schedule(this::stray, new CronTrigger("0 17 4 * * *"));
        }

        void videos() {
            try {
                int removed = service.sweepVideos();
                if (removed > 0) log.info("Set videos swept: {} deleted", removed);
            } catch (RuntimeException e) {
                log.warn("Set video sweep failed: {}", e.toString());
            }
        }

        void stray() {
            try {
                int removed = service.sweepStray();
                if (removed > 0) log.info("Stray set videos deleted: {}", removed);
            } catch (RuntimeException e) {
                log.warn("Stray set video sweep failed: {}", e.toString());
            }
        }
    }
}
