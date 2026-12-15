package com.tsu2track.fitness_tracker;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ExerciseSetRepository extends JpaRepository<ExerciseSet, Long> {
    /* "Last time" is before an anchor session when one is given (resuming
       it): an earlier day, or the same day and an earlier session. The
       same rule for every "last time" query, under the alias each uses. */
    String BEFORE_S2 = """
        (:beforeSessionId IS NULL
               OR s2.session.date < :beforeDate
               OR (s2.session.date = :beforeDate AND s2.session.id < :beforeSessionId))""";
    String BEFORE_SES = """
        (:beforeSessionId IS NULL
               OR ses.date < :beforeDate
               OR (ses.date = :beforeDate AND ses.id < :beforeSessionId))""";

    // A set belongs to whoever owns its session.
    Optional<ExerciseSet> findByIdAndSession_UserId(Long id, Long userId);
    // In logging (id) order. Without the ORDER BY, Postgres returns an
    // edited set after the others (H2 happened to keep id order).
    @Query("SELECT s FROM ExerciseSet s WHERE s.session.id = :sessionId ORDER BY s.id")
    List<ExerciseSet> findBySession_Id(@Param("sessionId") Long sessionId);

    // Past sessions: each session of the workout with its set count and
    // volume (weight × reps; 0 for sets that log no weight), [sessionId, sets, volume].
    @Query("""
        SELECT s.session.id, COUNT(s), SUM(s.weight * s.reps) FROM ExerciseSet s
        WHERE s.session.workout.id = :workoutId
        GROUP BY s.session.id
        """)
    List<Object[]> findSessionTotals(@Param("workoutId") Long workoutId);
    long countBySession_Id(Long sessionId);
    // Each of these sessions' set count, [sessionId, sets]; one with none isn't listed.
    @Query("SELECT s.session.id, COUNT(s) FROM ExerciseSet s WHERE s.session.id IN :ids GROUP BY s.session.id")
    List<Object[]> countBySessionIds(@Param("ids") Collection<Long> ids);

    // Which of these ids are sets of this account (POST /sets/existing).
    @Query("SELECT s.id FROM ExerciseSet s WHERE s.id IN :ids AND s.session.userId = :userId")
    List<Long> findOwnedIds(@Param("ids") List<Long> ids, @Param("userId") Long userId);
    boolean existsByIdAndSession_UserId(Long id, Long userId);
    boolean existsBySession_Id(Long sessionId);

    // Reset workout's question: the sets in the workout's finished sessions.
    @Query("SELECT COUNT(s) FROM ExerciseSet s WHERE s.session.workout.id = :workoutId AND s.session.finished = true")
    long countFinishedInWorkout(@Param("workoutId") Long workoutId);

    // Reset an exercise's history: its sets in these sessions go.
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM ExerciseSet s WHERE s.exercise.id = :exerciseId AND s.session.id IN :sessionIds")
    int deleteByExerciseInSessions(@Param("exerciseId") Long exerciseId, @Param("sessionIds") List<Long> sessionIds);

    // Reset a workout's history: every set in these sessions goes.
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("DELETE FROM ExerciseSet s WHERE s.session.id IN :sessionIds")
    int deleteInSessions(@Param("sessionIds") List<Long> sessionIds);

    // Every set of this exercise in the account's finished sessions, oldest
    // first (by session date, then session, then logging order). Built-in
    // exercises are shared, so the account filter is what keeps it theirs.
    @Query("""
        SELECT s FROM ExerciseSet s JOIN FETCH s.session ses
        WHERE s.exercise.id = :exerciseId AND ses.finished = true AND ses.userId = :userId
        ORDER BY ses.date, ses.id, s.id
        """)
    List<ExerciseSet> findFinishedSetsOldestFirst(@Param("exerciseId") Long exerciseId, @Param("userId") Long userId);

    // Ordered by id (= logging order): the live workout maps these onto
    // set rows by position, so the order is part of the contract. Only
    // sets of logType count: after a type change the exercise starts fresh.
    // Only finished sessions, as in any workout below: the open one isn't
    // "last time" (Refactor Plan 2, Q3-10). The session is the subquery's,
    // which is finished and before the anchor already.
    @Query("""
        SELECT s FROM ExerciseSet s
        WHERE s.exercise.id = :exerciseId
          AND s.logType = :logType
          AND s.session.id = (
            SELECT s2.session.id FROM ExerciseSet s2
            WHERE s2.exercise.id = :exerciseId
              AND s2.session.workout.id = :workoutId
              AND s2.logType = :logType
              AND s2.session.finished = true
              AND """ + BEFORE_S2 + """

            ORDER BY s2.session.date DESC, s2.session.id DESC
            LIMIT 1
          )
        ORDER BY s.id
        """)
    List<ExerciseSet> findLastSetsForExercise(
        @Param("workoutId") Long workoutId,
        @Param("exerciseId") Long exerciseId,
        @Param("logType") LogType logType,
        @Param("beforeSessionId") Long beforeSessionId,
        @Param("beforeDate") LocalDate beforeDate
    );

    // The same, but from the account's last finished session of the
    // exercise in any workout (the session comes with each set).
    @Query("""
        SELECT s FROM ExerciseSet s JOIN FETCH s.session ses
        WHERE s.exercise.id = :exerciseId
          AND s.logType = :logType
          AND ses.id = (
            SELECT s2.session.id FROM ExerciseSet s2
            WHERE s2.exercise.id = :exerciseId
              AND s2.logType = :logType
              AND s2.session.userId = :userId
              AND s2.session.finished = true
              AND """ + BEFORE_S2 + """

            ORDER BY s2.session.date DESC, s2.session.id DESC
            LIMIT 1
          )
        ORDER BY s.id
        """)
    List<ExerciseSet> findLastSetsInAnyWorkout(
        @Param("userId") Long userId,
        @Param("exerciseId") Long exerciseId,
        @Param("logType") LogType logType,
        @Param("beforeSessionId") Long beforeSessionId,
        @Param("beforeDate") LocalDate beforeDate
    );

    // Which of these sets (the ones with a video) are the exercise's, as
    // its current type, in the account's finished sessions before the
    // anchor; in this workout's only when workoutId is given. Newest
    // session first (POST /workouts/{id}/last-videos).
    @Query("""
        SELECT s FROM ExerciseSet s JOIN FETCH s.session ses LEFT JOIN ses.workout w
        WHERE s.id IN :ids
          AND s.exercise.id = :exerciseId
          AND s.logType = :logType
          AND ses.userId = :userId
          AND ses.finished = true
          AND (:workoutId IS NULL OR w.id = :workoutId)
          AND """ + BEFORE_SES + """

        ORDER BY ses.date DESC, ses.id DESC, s.id
        """)
    List<ExerciseSet> findVideoCandidates(
        @Param("ids") List<Long> ids,
        @Param("exerciseId") Long exerciseId,
        @Param("logType") LogType logType,
        @Param("userId") Long userId,
        @Param("workoutId") Long workoutId,
        @Param("beforeSessionId") Long beforeSessionId,
        @Param("beforeDate") LocalDate beforeDate
    );

    // The exercise's sets (as this type) in these sessions, in logging
    // order: where each set stood (set 1, 2, …) in its session.
    @Query("""
        SELECT s FROM ExerciseSet s
        WHERE s.session.id IN :sessionIds AND s.exercise.id = :exerciseId AND s.logType = :logType
        ORDER BY s.id
        """)
    List<ExerciseSet> findInSessionsForExercise(
        @Param("sessionIds") List<Long> sessionIds,
        @Param("exerciseId") Long exerciseId,
        @Param("logType") LogType logType
    );
}
