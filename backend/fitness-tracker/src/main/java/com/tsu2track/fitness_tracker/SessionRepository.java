package com.tsu2track.fitness_tracker;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SessionRepository extends JpaRepository<Session, Long> {
    Optional<Session> findByIdAndUserId(Long id, Long userId);
    List<Session> findByWorkout_Id(Long workoutId);
    List<Session> findByWorkout_IdAndFinishedTrue(Long workoutId);
    Page<Session> findByWorkout_IdOrderByDateDescIdDesc(Long workoutId, Pageable pageable);
    Optional<Session> findFirstByUserIdAndFinishedFalseOrderByDateDescIdDesc(Long userId);
    Optional<Session> findFirstByUserIdAndFinishedTrueOrderByDateDescIdDesc(Long userId);
    Optional<Session> findFirstByUserIdAndWorkout_IdAndFinishedTrueOrderByDateDescIdDesc(Long userId, Long workoutId);
    long countByUserIdAndFinishedTrueAndDateBetween(Long userId, LocalDate from, LocalDate to);

    // Finish: 1 if this call finished the account's open session, 0 if it
    // was already finished (or isn't theirs). A second finish at the same
    // moment waits on the row and then finds nothing to change.
    @Modifying(flushAutomatically = true)
    @Query("UPDATE Session s SET s.finished = true WHERE s.id = :id AND s.userId = :userId AND s.finished = false")
    int markFinished(@Param("id") Long id, @Param("userId") Long userId);

    // One date per finished session (two on a day: that date twice).
    @Query("""
        SELECT s.date FROM Session s
        WHERE s.userId = :userId AND s.finished = true AND s.date <= :until
        ORDER BY s.date DESC
        """)
    List<LocalDate> findFinishedSessionDatesUpTo(@Param("userId") Long userId, @Param("until") LocalDate until);

    // The Workouts tab: each workout's last finished date, [workoutId, date].
    @Query("""
        SELECT s.workout.id, MAX(s.date) FROM Session s
        WHERE s.userId = :userId AND s.finished = true
        GROUP BY s.workout.id
        """)
    List<Object[]> findLastFinishedDates(@Param("userId") Long userId);

    // The Workouts tab: the workouts with one in progress.
    @Query("SELECT DISTINCT s.workout.id FROM Session s WHERE s.userId = :userId AND s.finished = false")
    List<Long> findWorkoutIdsInProgress(@Param("userId") Long userId);

    // Workouts in progress, any account's, with no set and nothing done
    // since `before` (EmptySessionSweep). One with no activity time (from
    // before V3) is left alone.
    @Query("""
        SELECT s.id FROM Session s
        WHERE s.finished = false AND s.lastActivityAt < :before
          AND NOT EXISTS (SELECT 1 FROM ExerciseSet es WHERE es.session = s)
        ORDER BY s.id
        """)
    List<Long> findEmptyOpenIdsIdleSince(@Param("before") Instant before);

    // Finished sessions in [from, to] (Home's week strip).
    List<Session> findByUserIdAndFinishedTrueAndDateBetweenOrderByDateAscIdAsc(Long userId, LocalDate from, LocalDate to);

    // Whether the exercise is in a workout the account is still doing: in
    // that workout, or with a set logged in it (since removed from it).
    // A null userId asks about every account (built-ins are shared).
    @Query("""
        SELECT COUNT(s) > 0 FROM Session s
        WHERE (:userId IS NULL OR s.userId = :userId) AND s.finished = false
          AND (EXISTS (SELECT 1 FROM WorkoutExercise we
                       WHERE we.workout = s.workout AND we.exercise.id = :exerciseId)
               OR EXISTS (SELECT 1 FROM ExerciseSet es
                          WHERE es.session = s AND es.exercise.id = :exerciseId))
        """)
    boolean existsOpenSessionWith(@Param("userId") Long userId, @Param("exerciseId") Long exerciseId);

    @Query("""
        SELECT s FROM Session s
        WHERE s.workout.id = :workoutId
          AND (s.date < :date OR (s.date = :date AND s.id < :sessionId))
        ORDER BY s.date DESC, s.id DESC
        LIMIT 1
        """)
    Optional<Session> findPreviousSession(
        @Param("workoutId") Long workoutId,
        @Param("date") LocalDate date,
        @Param("sessionId") Long sessionId
    );
}
