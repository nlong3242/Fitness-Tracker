package com.tsu2track.fitness_tracker;

import java.time.LocalDate;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonProperty;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;

// The daily step goal from fromDate on (V28). GET /profile/step-goals
// sends these as {from, steps}, oldest first.
@Entity
public class StepGoalChange extends Owned {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @JsonIgnore
    private Long id;

    @Column(nullable = false)
    @JsonProperty("from")
    private LocalDate fromDate;

    @Column(nullable = false)
    private Integer steps;

    public StepGoalChange() {}

    public StepGoalChange(LocalDate fromDate, int steps) {
        this.fromDate = fromDate;
        this.steps = steps;
    }

    @JsonIgnore
    public Long getId() { return id; }
    @JsonProperty("from")
    public LocalDate getFromDate() { return fromDate; }
    public Integer getSteps() { return steps; }
    public void setSteps(Integer steps) { this.steps = steps; }
}
