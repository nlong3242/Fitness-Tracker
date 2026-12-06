package com.tsu2track.fitness_tracker;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

/* The thread LiveCardService's sends wait on (a rest's end, then a call
   to Apple). One is plenty: a send takes well under a second. */
@Configuration
public class LiveCardConfig {
    @Bean
    ThreadPoolTaskScheduler liveCardScheduler() {
        ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("live-card-");
        return scheduler;
    }
}
