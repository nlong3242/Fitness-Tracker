package com.tsu2track.fitness_tracker.service;

import java.time.LocalDate;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.tsu2track.fitness_tracker.ScheduleStatus;
import com.tsu2track.fitness_tracker.ScheduledWorkout;
import com.tsu2track.fitness_tracker.ScheduledWorkoutRepository;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.Workout;
import com.tsu2track.fitness_tracker.WorkoutRepository;
import com.tsu2track.fitness_tracker.dto.CreateScheduledWorkoutRequest;
import com.tsu2track.fitness_tracker.dto.UpdateScheduledWorkoutRequest;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* The calendar's saved entries: listing a range or a day (repeat rules'
   days included, CalendarPlans), planning, changing and deleting.
   One plan (PLANNED/SKIPPED) per date and workout: 409 for a second.
   Another account's workout or session in a body is 400, another
   account's entry 404. */
@Service
public class ScheduleService {
    private final ScheduledWorkoutRepository scheduledWorkoutRepository;
    private final WorkoutRepository workoutRepository;
    private final SessionRepository sessionRepository;
    private final CalendarPlans calendarPlans;

    public ScheduleService(ScheduledWorkoutRepository scheduledWorkoutRepository,
                           WorkoutRepository workoutRepository,
                           SessionRepository sessionRepository,
                           CalendarPlans calendarPlans) {
        this.scheduledWorkoutRepository = scheduledWorkoutRepository;
        this.workoutRepository = workoutRepository;
        this.sessionRepository = sessionRepository;
        this.calendarPlans = calendarPlans;
    }

    public List<ScheduledWorkout> between(LocalDate from, LocalDate to) {
        return calendarPlans.between(from, to);
    }

    public List<ScheduledWorkout> on(LocalDate date) {
        return calendarPlans.on(date);
    }

    public ScheduledWorkout create(CreateScheduledWorkoutRequest body) {
        Workout workout = workoutRepository.findByIdAndUserId(body.workoutId(), CurrentUser.id())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Workout not found"));

        ScheduleStatus status = body.status() != null ? body.status() : ScheduleStatus.PLANNED;
        if (status != ScheduleStatus.COMPLETED && (scheduledWorkoutRepository
                .existsByDateAndWorkout_IdAndStatusNot(body.date(), body.workoutId(), ScheduleStatus.COMPLETED)
                || (body.repeatDate() == null && calendarPlans.hasUnsavedDay(body.workoutId(), body.date())))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This workout is already scheduled for that date");
        }

        // Saving a day a repeat rule planned: it must be one, and only once.
        if (body.repeatDate() != null) {
            if (!calendarPlans.plans(workout.getId(), body.repeatDate())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "This workout doesn't repeat on that day");
            }
            if (scheduledWorkoutRepository.existsByWorkout_IdAndRepeatDate(workout.getId(), body.repeatDate())
                    || calendarPlans.isCleared(workout.getId(), body.repeatDate())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "That repeat day is already saved");
            }
        }

        ScheduledWorkout scheduled = new ScheduledWorkout();
        scheduled.setDate(body.date());
        scheduled.setRepeatDate(body.repeatDate());
        scheduled.setWorkout(workout);
        scheduled.setNotes(body.notes());
        scheduled.setStatus(status);
        if (body.sessionId() != null) scheduled.setSession(bodySession(body.sessionId(), null));
        return scheduledWorkoutRepository.save(scheduled);
    }

    public ScheduledWorkout update(Long id, UpdateScheduledWorkoutRequest body) {
        ScheduledWorkout scheduled = owned(id);
        // One plan (PLANNED/SKIPPED) per date and workout; COMPLETED entries
        // can repeat, one per session (a workout done twice in a day).
        LocalDate newDate = body.date() != null ? body.date() : scheduled.getDate();
        ScheduleStatus newStatus = body.status() != null ? body.status() : scheduled.getStatus();
        if (newStatus != ScheduleStatus.COMPLETED && (scheduledWorkoutRepository
                .existsByDateAndWorkout_IdAndStatusNotAndIdNot(newDate, scheduled.getWorkoutId(), ScheduleStatus.COMPLETED, id)
                || (!newDate.equals(scheduled.getDate()) && calendarPlans.hasUnsavedDay(scheduled.getWorkoutId(), newDate)))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This workout is already scheduled for that date");
        }
        scheduled.setDate(newDate);
        scheduled.setStatus(newStatus);
        if (body.notes() != null) scheduled.setNotes(body.notes());
        if (body.sessionId() != null) scheduled.setSession(bodySession(body.sessionId(), id));
        return scheduledWorkoutRepository.save(scheduled);
    }

    @Transactional
    public void delete(Long id) {
        ScheduledWorkout scheduled = owned(id);
        calendarPlans.clearDaysOf(scheduled);
        scheduledWorkoutRepository.delete(scheduled);
    }

    private ScheduledWorkout owned(Long id) {
        return scheduledWorkoutRepository.findByIdAndUserId(id, CurrentUser.id())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Scheduled workout not found"));
    }

    // A session named in a request body: another account's is a bad
    // request (400), not a missing entry. A session is on one entry only
    // (session_id is unique): already on another (not entryId) is a 409.
    private Session bodySession(Long sessionId, Long entryId) {
        Session session = sessionRepository.findByIdAndUserId(sessionId, CurrentUser.id())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Session not found"));
        scheduledWorkoutRepository.findBySession_Id(sessionId)
            .filter(other -> !other.getId().equals(entryId))
            .ifPresent(other -> {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "That workout is already on the calendar");
            });
        return session;
    }
}
