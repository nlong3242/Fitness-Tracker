package com.tsu2track.fitness_tracker;

import java.time.LocalDate;
import java.time.LocalDateTime;

import com.fasterxml.jackson.annotation.JsonIgnore;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;

// An account's profile (V8), keyed by the account's id. See ProfileService.
@Entity
public class UserProfile {
    // The rest timer's length until one is set: 3:00.
    public static final int DEFAULT_REST_SECONDS = 180;
    // The one-side rest's length until one is set: 0:30.
    public static final int DEFAULT_SIDE_REST_SECONDS = 30;
    // The daily step goal until one is set.
    public static final int DEFAULT_STEP_GOAL = 10000;

    @Id
    @JsonIgnore
    private Long userId;

    @Column(name = "display_name", nullable = false)
    private String name;

    private LocalDate birthDate;
    private Integer heightCm;
    private Integer weeklyGoal;

    // The rest timer's length in seconds (V18), set in Settings. Not part
    // of the profile form, so PUT /profile leaves it alone.
    private Integer restSeconds;

    // Whether the live workout shows its stopwatch (V19), set in Settings.
    // Null = on. Workout times are recorded either way.
    private Boolean showWorkoutTimer;

    // Whether logging a set starts the rest timer (V22), set in Settings.
    // Null = on.
    private Boolean restTimerOn;

    // The one-side rest (V32), set in Settings: after the first side of a
    // one-sided set, before the other side. Null = 0:30 and on.
    private Integer sideRestSeconds;
    private Boolean sideRestOn;

    // The daily step goal (V28), set on the Steps page; its history is in
    // step_goal_change. Null = 10,000. PUT /profile leaves it alone.
    private Integer stepGoal;

    @JsonIgnore
    @Column(nullable = false)
    private LocalDateTime updatedAt;

    public UserProfile() {}

    public UserProfile(Long userId) {
        this.userId = userId;
    }

    public Long getUserId() { return userId; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public LocalDate getBirthDate() { return birthDate; }
    public void setBirthDate(LocalDate birthDate) { this.birthDate = birthDate; }
    public Integer getHeightCm() { return heightCm; }
    public void setHeightCm(Integer heightCm) { this.heightCm = heightCm; }
    public Integer getWeeklyGoal() { return weeklyGoal; }
    public void setWeeklyGoal(Integer weeklyGoal) { this.weeklyGoal = weeklyGoal; }
    // Never null in the JSON: the default when none was set.
    public int getRestSeconds() { return restSeconds != null ? restSeconds : DEFAULT_REST_SECONDS; }
    public void setRestSeconds(Integer restSeconds) { this.restSeconds = restSeconds; }
    // Never null in the JSON: on unless turned off.
    public boolean getShowWorkoutTimer() { return showWorkoutTimer == null || showWorkoutTimer; }
    public void setShowWorkoutTimer(Boolean showWorkoutTimer) { this.showWorkoutTimer = showWorkoutTimer; }

    public boolean getRestTimerOn() { return restTimerOn == null || restTimerOn; }
    public void setRestTimerOn(Boolean restTimerOn) { this.restTimerOn = restTimerOn; }
    // Never null in the JSON: the defaults when none was set.
    public int getSideRestSeconds() { return sideRestSeconds != null ? sideRestSeconds : DEFAULT_SIDE_REST_SECONDS; }
    public void setSideRestSeconds(Integer sideRestSeconds) { this.sideRestSeconds = sideRestSeconds; }
    public boolean getSideRestOn() { return sideRestOn == null || sideRestOn; }
    public void setSideRestOn(Boolean sideRestOn) { this.sideRestOn = sideRestOn; }
    // Never null in the JSON: the default when none was set.
    public int getStepGoal() { return stepGoal != null ? stepGoal : DEFAULT_STEP_GOAL; }
    public void setStepGoal(Integer stepGoal) { this.stepGoal = stepGoal; }
    public LocalDateTime getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(LocalDateTime updatedAt) { this.updatedAt = updatedAt; }
}
