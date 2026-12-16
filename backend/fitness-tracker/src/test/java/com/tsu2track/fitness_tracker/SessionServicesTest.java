package com.tsu2track.fitness_tracker;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.context.annotation.Import;

import com.tsu2track.fitness_tracker.security.AuthConfig;
import com.tsu2track.fitness_tracker.service.CalendarPlans;
import com.tsu2track.fitness_tracker.service.EmptySessionSweep;
import com.tsu2track.fitness_tracker.service.ExerciseHistoryService;
import com.tsu2track.fitness_tracker.service.ExerciseNotes;
import com.tsu2track.fitness_tracker.service.ExerciseService;
import com.tsu2track.fitness_tracker.service.HiddenExercises;
import com.tsu2track.fitness_tracker.service.HomeOverviewService;
import com.tsu2track.fitness_tracker.service.LastTimeService;
import com.tsu2track.fitness_tracker.service.SessionCleanup;
import com.tsu2track.fitness_tracker.service.SessionFinishService;
import com.tsu2track.fitness_tracker.service.SessionHistoryService;
import com.tsu2track.fitness_tracker.service.SessionLookups;
import com.tsu2track.fitness_tracker.service.SessionService;
import com.tsu2track.fitness_tracker.service.SetService;
import com.tsu2track.fitness_tracker.service.WeeklyGoals;

/* The session and exercise services on the JPA slice, each test as a
   fresh account (LoggedIn, after the slice so it runs in its transaction).
   One list for every such test, so Spring builds this context once for
   all of them; a new session service goes here. */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@DataJpaTest
@ExtendWith(LoggedIn.class)
@Import({ SessionService.class, SessionLookups.class, SessionCleanup.class, SetService.class, SessionFinishService.class, EmptySessionSweep.class,
          SessionHistoryService.class, HomeOverviewService.class, LastTimeService.class, ExerciseService.class, ExerciseHistoryService.class,
          ExerciseNotes.class, HiddenExercises.class, WeeklyGoals.class, CalendarPlans.class, AuthConfig.class })
public @interface SessionServicesTest {
}
