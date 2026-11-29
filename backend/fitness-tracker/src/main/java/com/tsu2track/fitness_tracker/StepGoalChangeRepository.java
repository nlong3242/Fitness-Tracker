package com.tsu2track.fitness_tracker;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface StepGoalChangeRepository extends JpaRepository<StepGoalChange, Long> {
    Optional<StepGoalChange> findByUserIdAndFromDate(Long userId, LocalDate fromDate);
    List<StepGoalChange> findByUserIdOrderByFromDateAsc(Long userId);

    // Changes dated after `from` (say a goal set for tomorrow, then one for
    // today): the newer change counts from its day on, so they go.
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from StepGoalChange c where c.userId = :userId and c.fromDate > :from")
    void deleteLaterThan(@Param("userId") Long userId, @Param("from") LocalDate from);
}
