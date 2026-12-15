package com.tsu2track.fitness_tracker.dto;

import java.time.Instant;
import java.util.List;

import jakarta.validation.constraints.Size;

/* POST /sessions/{id}/finish. finishedAt (optional): when the workout ended, if not now (auto-end).
   exerciseIds (optional): exactly the exercises done today, in order,
   when they differ from the workout's (added, replaced or removed during
   the workout); it wins over orderedExerciseIds. updateWorkout: also
   make the workout's own list match exerciseIds, from now on. */
public class FinishBody {
    @Size(max = Limits.MAX_IDS)
    private List<Long> orderedExerciseIds;
    @Size(max = Limits.MAX_IDS)
    private List<Long> exerciseIds;
    private boolean updateWorkout;
    private Instant finishedAt;
    // Tick it off on the calendar too (SessionFinishService.completeOnCalendar):
    // the app sends this; scheduledWorkoutId is the plan it was started from.
    private boolean syncCalendar;
    private Long scheduledWorkoutId;
    public boolean isSyncCalendar() { return syncCalendar; }
    public void setSyncCalendar(boolean syncCalendar) { this.syncCalendar = syncCalendar; }
    public Long getScheduledWorkoutId() { return scheduledWorkoutId; }
    public void setScheduledWorkoutId(Long scheduledWorkoutId) { this.scheduledWorkoutId = scheduledWorkoutId; }
    public List<Long> getOrderedExerciseIds() { return orderedExerciseIds; }
    public void setOrderedExerciseIds(List<Long> orderedExerciseIds) { this.orderedExerciseIds = orderedExerciseIds; }
    public List<Long> getExerciseIds() { return exerciseIds; }
    public void setExerciseIds(List<Long> exerciseIds) { this.exerciseIds = exerciseIds; }
    public boolean isUpdateWorkout() { return updateWorkout; }
    public void setUpdateWorkout(boolean updateWorkout) { this.updateWorkout = updateWorkout; }
    public Instant getFinishedAt() { return finishedAt; }
    public void setFinishedAt(Instant finishedAt) { this.finishedAt = finishedAt; }
}
