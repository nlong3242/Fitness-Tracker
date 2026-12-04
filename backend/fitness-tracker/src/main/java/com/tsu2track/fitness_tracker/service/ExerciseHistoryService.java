package com.tsu2track.fitness_tracker.service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.tsu2track.fitness_tracker.Exercise;
import com.tsu2track.fitness_tracker.ExerciseRepository;
import com.tsu2track.fitness_tracker.ExerciseSet;
import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.LogType;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.Side;
import com.tsu2track.fitness_tracker.security.CurrentUser;

import jakarta.persistence.EntityManager;

/* An exercise's history across every workout that uses it: its PRs, and
   its finished sessions newest first, a page at a time. Unfinished
   sessions (the one in progress) never count.

   ★ (pr): the set shown as the Best set, so the star always matches the
   Best set card: one star, or one per side (bestLeft / bestRight) for a
   unilateral exercise. None while there's no set above 0 kg (no Best
   set either).

   Every session is listed, each with the type it was logged as (the app
   puts a divider where it changes), but records, ★ and the trend only
   count sets of the exercise's current type: after a type change it
   starts fresh. */
@Service
public class ExerciseHistoryService {
    private final ExerciseRepository exerciseRepository;
    private final ExerciseSetRepository exerciseSetRepository;
    private final EntityManager entityManager;

    public ExerciseHistoryService(ExerciseRepository exerciseRepository,
                                  ExerciseSetRepository exerciseSetRepository,
                                  EntityManager entityManager) {
        this.exerciseRepository = exerciseRepository;
        this.exerciseSetRepository = exerciseSetRepository;
        this.entityManager = entityManager;
    }

    // id: the set's, for its video on the phone (the app's History).
    public record HistorySet(Long id, double weight, int reps, Integer durationSeconds, Double distanceKm,
                             Integer rir, Side side, boolean pr) {}
    public record HistorySession(Long sessionId, LocalDate date, Long workoutId, LogType logType,
                                 List<HistorySet> sets) {}
    public record Record(double weight, int reps, Integer durationSeconds, Double distanceKm, LocalDate date) {}
    /* logType: the exercise's type now, which the records are for.
       bestSet: the best two-sided set; bestLeft / bestRight: the same per
       side. "Best" depends on the type:
         Weight & reps    highest estimated one-rep max, weight × (1 + reps / 30),
                          among sets above 0 kg
         Reps             most reps
         Time             longest time
         Distance & time  longest distance, the quicker time breaking a tie
                          (longest time when there's no distance)
         Weight & distance most weight, then the longest distance, then the
                          quicker time (when both have one), among sets above 0 kg
       heaviest (Weight & reps): most weight on any side, more reps breaking
       a tie. fastestPace (Distance & time): least time per km.
       Each is null until it has a finished set; the earliest wins a tie. */
    public record Records(LogType logType, Record heaviest, Record bestSet, Record bestLeft, Record bestRight,
                          Record fastestPace) {}
    /* The History tab's chart: each day's best by the same measure as
       Best set, one point per day and side (side null when two-sided),
       oldest first. Sessions on the same day share a point: the chart shows
       progress over time, and the list below it shows every session. metric says what value is:
         MAX_KG   estimated one-rep max (Weight & reps, sets above 0 kg)
         REPS     most reps
         SECONDS  longest time (Time, and Distance & time with no distances)
         KM       longest distance (Distance & time; sessions without one left out)
         KG       most weight (Weight & distance, sets above 0 kg; Weight &
                  time once a set has weight, else SECONDS) */
    public record TrendPoint(LocalDate date, Side side, double value) {}
    public record Trend(String metric, List<TrendPoint> points) {}
    // trend: only on the first page.
    public record History(Records records, List<HistorySession> sessions, boolean hasMore, Trend trend) {}

    @Transactional(readOnly = true)
    public History history(Long exerciseId, int page, int size) {
        Exercise exercise = exerciseRepository.findUsable(exerciseId);
        LogType type = exercise.getLogType();
        List<ExerciseSet> sets = exerciseSetRepository.findFinishedSetsOldestFirst(exerciseId, CurrentUser.id());

        Record heaviest = null;
        Record fastestPace = null;
        for (ExerciseSet set : sets) {
            if (!counts(type, set)) continue;
            Record here = record(set);
            if (type == LogType.WEIGHT_REPS && (heaviest == null || set.getWeight() > heaviest.weight()
                    || (set.getWeight() == heaviest.weight() && set.getReps() > heaviest.reps()))) {
                heaviest = here;
            }
            if (type == LogType.DISTANCE_TIME && set.getDistanceKm() != null
                    && (fastestPace == null || pace(here) < pace(fastestPace))) {
                fastestPace = here;
            }
        }
        // Best set per side (the null key: two-sided); these get the ★.
        Map<Side, ExerciseSet> best = bestSets(type, sets);
        Set<Long> starred = new HashSet<>();
        for (ExerciseSet set : best.values()) starred.add(set.getId());

        Map<Long, HistorySession> sessions = new LinkedHashMap<>();
        for (ExerciseSet set : sets) {
            Session session = set.getSession();
            sessions.computeIfAbsent(session.getId(), id ->
                    new HistorySession(id, session.getDate(), session.getWorkoutId(), set.getLogType(), new ArrayList<>()))
                .sets().add(new HistorySet(set.getId(), set.getWeight(), set.getReps(), set.getDurationSeconds(),
                    set.getDistanceKm(), set.getRir(), set.getSide(), starred.contains(set.getId())));
        }

        List<HistorySession> newestFirst = new ArrayList<>(sessions.values());
        Collections.reverse(newestFirst);
        int from = (int) Math.min((long) page * size, newestFirst.size());
        int to = (int) Math.min((long) from + size, newestFirst.size());
        Records records = new Records(type, heaviest, recordOf(best.get(null)), recordOf(best.get(Side.LEFT)),
            recordOf(best.get(Side.RIGHT)), fastestPace);
        return new History(records, newestFirst.subList(from, to), to < newestFirst.size(),
            page == 0 ? trend(type, sets) : null);
    }

    /* Home's Latest PR: the newest finished session (by its date, then
       the order they were made) that holds a ★, i.e. some exercise's
       current Best set, the same as the History tab shows. sides: that
       exercise's ★ sets in that session, one for a two-sided exercise, one
       or both (LEFT first) for a one-sided one. Several exercises with a ★
       in that session: the one logged last. Null with no ★ anywhere.

       Usually one query, however long the history (M11): the database
       ranks each exercise's counted sets per side by the same measure as
       Best set (oldest first breaking a tie) and returns the top one, the
       ★. Weight & distance compares times only when both sets have one,
       which isn't a plain order, so when there's any of it a second query
       (on just those sets) adds the quickest of its top group. The few sets
       that come back go through bestSets, so the ★ is decided exactly as
       History decides it. */
    public record PrSide(Side side, double weight, int reps, Integer durationSeconds, Double distanceKm) {}
    public record LatestPr(Long exerciseId, String exerciseName, LogType logType, Long sessionId,
                           Long workoutId, LocalDate date, List<PrSide> sides) {}

    // Kept for tests that log more sessions than the walk this replaced
    // looked at in one go.
    public static final int SESSIONS_PER_PAGE = 20;

    /* Each exercise's counted sets (as counts()) in the account's finished
       sessions. measure: what Best set compares first (higher wins);
       then_by: what breaks a tie in it (lower wins). The %s: the one-rep
       max (EPLEY_REPS), then an extra condition (countedSets). */
    private static final String COUNTED_SETS = """
        SELECT es.id, es.exercise_id, es.side, es.duration_seconds, e.log_type,
          s.date, s.id AS session_id,
          CASE e.log_type
            WHEN 'WEIGHT_REPS' THEN %s
            WHEN 'REPS' THEN CAST(es.reps AS DOUBLE PRECISION)
            WHEN 'TIME' THEN CAST(es.duration_seconds AS DOUBLE PRECISION)
            WHEN 'DISTANCE_TIME' THEN CAST(COALESCE(es.distance_km, 0) AS DOUBLE PRECISION)
            ELSE es.weight
          END AS measure,
          CASE e.log_type
            WHEN 'DISTANCE_TIME' THEN CAST(CASE WHEN COALESCE(es.distance_km, 0) > 0
              THEN es.duration_seconds ELSE -es.duration_seconds END AS DOUBLE PRECISION)
            WHEN 'WEIGHT_DISTANCE' THEN CAST(-COALESCE(es.distance_km, 0) AS DOUBLE PRECISION)
            WHEN 'WEIGHT_TIME' THEN CAST(-es.duration_seconds AS DOUBLE PRECISION)
            ELSE CAST(0 AS DOUBLE PRECISION)
          END AS then_by
        FROM exercise_set es
        JOIN session s ON s.id = es.session_id
        JOIN exercise e ON e.id = es.exercise_id
        WHERE s.user_id = :userId AND s.finished = TRUE
          AND es.log_type = e.log_type
          AND NOT (e.log_type IN ('WEIGHT_REPS', 'WEIGHT_DISTANCE') AND es.weight <= 0)
          %s
        """;

    // The top set per exercise and side, with its type: [id, log_type].
    private static final String TOP_SETS = """
        SELECT r.id, r.log_type FROM (
          SELECT c.id, c.log_type, ROW_NUMBER() OVER (PARTITION BY c.exercise_id, c.side
            ORDER BY c.measure DESC, c.then_by, c.date, c.session_id, c.id) AS n
          FROM (%s) c
        ) r WHERE r.n = 1
        """.formatted(countedSets(""));

    // Weight & distance only: the quickest set of each top group (one with
    // a time first). [id]
    private static final String QUICKEST_WEIGHT_DISTANCE = """
        SELECT r.id FROM (
          SELECT c.id, ROW_NUMBER() OVER (PARTITION BY c.exercise_id, c.side
            ORDER BY c.measure DESC, c.then_by, c.duration_seconds ASC NULLS LAST,
                     c.date, c.session_id, c.id) AS n
          FROM (%s) c
        ) r WHERE r.n = 1
        """.formatted(countedSets("AND e.log_type = 'WEIGHT_DISTANCE'"));

    @Transactional(readOnly = true)
    public LatestPr latestPr() {
        Long userId = CurrentUser.id();
        List<Long> ids = new ArrayList<>();
        boolean weightDistance = false;
        for (Object row : entityManager.createNativeQuery(TOP_SETS).setParameter("userId", userId).getResultList()) {
            Object[] cols = (Object[]) row;
            ids.add(((Number) cols[0]).longValue());
            weightDistance |= LogType.WEIGHT_DISTANCE.name().equals(String.valueOf(cols[1]));
        }
        if (weightDistance) {
            for (Object id : entityManager.createNativeQuery(QUICKEST_WEIGHT_DISTANCE)
                    .setParameter("userId", userId).getResultList()) {
                ids.add(((Number) id).longValue());
            }
        }
        if (ids.isEmpty()) return null;
        List<ExerciseSet> candidates = entityManager.createQuery("""
                SELECT s FROM ExerciseSet s JOIN FETCH s.session ses JOIN FETCH s.exercise
                WHERE s.id IN :ids ORDER BY ses.date, ses.id, s.id
                """, ExerciseSet.class)
            .setParameter("ids", ids)
            .getResultList();

        // The ★ sets: each exercise's Best set per side.
        Map<Long, List<ExerciseSet>> byExercise = new LinkedHashMap<>();
        for (ExerciseSet set : candidates) {
            byExercise.computeIfAbsent(set.getExercise().getId(), id -> new ArrayList<>()).add(set);
        }
        List<ExerciseSet> stars = new ArrayList<>();
        for (List<ExerciseSet> sets : byExercise.values()) {
            stars.addAll(bestSets(sets.get(0).getExercise().getLogType(), sets).values());
        }
        if (stars.isEmpty()) return null;

        Session session = stars.stream()
            .map(ExerciseSet::getSession)
            .max(Comparator.comparing(Session::getDate).thenComparing(Session::getId))
            .get();
        List<ExerciseSet> inSession = stars.stream()
            .filter(set -> set.getSession().getId().equals(session.getId()))
            .sorted(Comparator.comparing(ExerciseSet::getId))
            .toList();
        Exercise exercise = inSession.get(inSession.size() - 1).getExercise();   // logged last
        List<ExerciseSet> pr = new ArrayList<>(inSession.stream()
            .filter(set -> set.getExercise().getId().equals(exercise.getId()))
            .toList());
        pr.sort(Comparator.comparing(set -> set.getSide() == Side.RIGHT));
        return new LatestPr(exercise.getId(), exercise.getName(), exercise.getLogType(), session.getId(),
            session.getWorkoutId(), session.getDate(),
            pr.stream().map(set -> new PrSide(set.getSide(), set.getWeight(), set.getReps(),
                set.getDurationSeconds(), set.getDistanceKm())).toList());
    }

    private static Trend trend(LogType type, List<ExerciseSet> sets) {
        boolean anyKm = type == LogType.DISTANCE_TIME
            && sets.stream().anyMatch(set -> set.getLogType() == type && set.getDistanceKm() != null);
        boolean anyKg = type == LogType.WEIGHT_TIME
            && sets.stream().anyMatch(set -> set.getLogType() == type && set.getWeight() > 0);
        String metric = switch (type) {
            case WEIGHT_REPS -> "MAX_KG";
            case REPS -> "REPS";
            case TIME -> "SECONDS";
            case DISTANCE_TIME -> anyKm ? "KM" : "SECONDS";
            case WEIGHT_DISTANCE -> "KG";
            case WEIGHT_TIME -> anyKg ? "KG" : "SECONDS";
        };
        // Sets come oldest first, so the points do too.
        Map<String, TrendPoint> points = new LinkedHashMap<>();
        for (ExerciseSet set : sets) {
            if (set.getLogType() != type) continue;
            Double value = switch (metric) {
                case "MAX_KG" -> set.getWeight() > 0 ? oneRepMax(record(set)) : null;
                case "KG" -> set.getWeight() > 0 ? set.getWeight() : null;
                case "REPS" -> (double) set.getReps();
                case "KM" -> set.getDistanceKm();
                default -> set.getDurationSeconds() == null ? null : (double) set.getDurationSeconds();
            };
            if (value == null) continue;
            double rounded = Math.round(value * 10) / 10.0;
            points.merge(set.getSession().getDate() + "/" + set.getSide(),
                new TrendPoint(set.getSession().getDate(), set.getSide(), rounded),
                (a, b) -> b.value() > a.value() ? b : a);
        }
        return new Trend(metric, new ArrayList<>(points.values()));
    }

    /* Each side's Best set (the null key: two-sided sets), the ones with
       the ★. Shared by the History tab and Home's Latest PR so they always
       agree. Sets come oldest first, so the earliest wins a tie. */
    static Map<Side, ExerciseSet> bestSets(LogType type, List<ExerciseSet> oldestFirst) {
        Map<Side, ExerciseSet> best = new HashMap<>();
        for (ExerciseSet set : oldestFirst) {
            if (!counts(type, set)) continue;
            ExerciseSet current = best.get(set.getSide());
            if (current == null || better(type, record(set), record(current))) best.put(set.getSide(), set);
        }
        return best;
    }

    // Whether a set counts towards records: the exercise's current type,
    // and above 0 kg for Weight & reps and Weight & distance (Weight &
    // time's weight is optional: a bodyweight hold counts).
    private static boolean counts(LogType type, ExerciseSet set) {
        boolean weighted = type == LogType.WEIGHT_REPS || type == LogType.WEIGHT_DISTANCE;
        return set.getLogType() == type && !(weighted && set.getWeight() <= 0);
    }

    private static Record recordOf(ExerciseSet set) {
        return set == null ? null : record(set);
    }

    private static Record record(ExerciseSet set) {
        return new Record(set.getWeight(), set.getReps(), set.getDurationSeconds(), set.getDistanceKm(),
            set.getSession().getDate());
    }

    // Whether a beats b as the type's Best set (see Records).
    private static boolean better(LogType type, Record a, Record b) {
        return switch (type) {
            case WEIGHT_REPS -> oneRepMax(a) > oneRepMax(b);
            case REPS -> a.reps() > b.reps();
            case TIME -> a.durationSeconds() > b.durationSeconds();
            case DISTANCE_TIME -> {
                double da = a.distanceKm() != null ? a.distanceKm() : 0;
                double db = b.distanceKm() != null ? b.distanceKm() : 0;
                if (da != db) yield da > db;
                yield da > 0 ? a.durationSeconds() < b.durationSeconds()
                             : a.durationSeconds() > b.durationSeconds();
            }
            case WEIGHT_DISTANCE -> {
                if (a.weight() != b.weight()) yield a.weight() > b.weight();
                double da = a.distanceKm() != null ? a.distanceKm() : 0;
                double db = b.distanceKm() != null ? b.distanceKm() : 0;
                if (da != db) yield da > db;
                yield a.durationSeconds() != null && b.durationSeconds() != null
                    && a.durationSeconds() < b.durationSeconds();
            }
            // The heaviest, then the longest.
            case WEIGHT_TIME -> a.weight() != b.weight() ? a.weight() > b.weight()
                : a.durationSeconds() > b.durationSeconds();
        };
    }

    // Epley's estimated one-rep max, weight × (1 + reps / 30): here and in
    // the SQL (COUNTED_SETS), so Best set and the records agree.
    static final int EPLEY_REPS = 30;

    private static double oneRepMax(Record r) {
        return r.weight() * (1 + r.reps() / (double) EPLEY_REPS);
    }

    private static String countedSets(String extraCondition) {
        return COUNTED_SETS.formatted(
            "es.weight * (1 + CAST(es.reps AS DOUBLE PRECISION) / " + EPLEY_REPS + ")", extraCondition);
    }

    // Seconds per km.
    private static double pace(Record r) {
        return r.durationSeconds() / r.distanceKm();
    }
}
