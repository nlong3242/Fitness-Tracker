package com.tsu2track.fitness_tracker.service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.tsu2track.fitness_tracker.Exercise;
import com.tsu2track.fitness_tracker.ExerciseRepository;
import com.tsu2track.fitness_tracker.ExerciseSet;
import com.tsu2track.fitness_tracker.ExerciseSetRepository;
import com.tsu2track.fitness_tracker.LogType;
import com.tsu2track.fitness_tracker.Session;
import com.tsu2track.fitness_tracker.SessionRepository;
import com.tsu2track.fitness_tracker.Side;
import com.tsu2track.fitness_tracker.Workout;
import com.tsu2track.fitness_tracker.WorkoutRepository;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* "Last time": a session's sets, and the sets and totals of the time
   before, which the live workout and the summary show beside today's. */
@Service
public class LastTimeService {
    // GET /workouts/{id}/sessions/{id}/previous-totals: the session before's totals.
    public static class SessionTotals {
        private int exercises;
        private int sets;
        private int reps;
        private double volume;
        private int durationSeconds;   // Time and Distance & time sets
        private double distanceKm;
        private LocalDate date;        // the session these are from ("Compared with Mon 23 Nov")

        public LocalDate getDate() { return date; }
        public void setDate(LocalDate date) { this.date = date; }
        public int getExercises() { return exercises; }
        public int getSets() { return sets; }
        public int getReps() { return reps; }
        public double getVolume() { return volume; }
        public int getDurationSeconds() { return durationSeconds; }
        public double getDistanceKm() { return distanceKm; }

        public void setExercises(int exercises) { this.exercises = exercises; }
        public void setSets(int sets) { this.sets = sets; }
        public void setReps(int reps) { this.reps = reps; }
        public void setVolume(double volume) { this.volume = volume; }
        public void setDurationSeconds(int durationSeconds) { this.durationSeconds = durationSeconds; }
        public void setDistanceKm(double distanceKm) { this.distanceKm = distanceKm; }
    }

    private final SessionRepository sessionRepository;
    private final WorkoutRepository workoutRepository;
    private final ExerciseRepository exerciseRepository;
    private final ExerciseSetRepository exerciseSetRepository;
    private final SessionLookups lookups;

    public LastTimeService(SessionRepository sessionRepository,
                           WorkoutRepository workoutRepository,
                           ExerciseRepository exerciseRepository,
                           ExerciseSetRepository exerciseSetRepository,
                           SessionLookups lookups) {
        this.sessionRepository = sessionRepository;
        this.workoutRepository = workoutRepository;
        this.exerciseRepository = exerciseRepository;
        this.exerciseSetRepository = exerciseSetRepository;
        this.lookups = lookups;
    }

    public Optional<SessionTotals> findPreviousTotals(Long workoutId, Long sessionId) {
        lookups.ownedWorkout(workoutId);
        Session current = lookups.ownedSession(sessionId);
        Optional<Session> previous = sessionRepository.findPreviousSession(workoutId, current.getDate(), sessionId);
        if (!previous.isPresent()) {
            return Optional.empty();
        }

        List<ExerciseSet> sets = exerciseSetRepository.findBySession_Id(previous.get().getId());
        Set<Long> uniqueExercises = new HashSet<>();
        int repsTotal = 0;
        double volumeTotal = 0;
        int durationTotal = 0;
        double distanceTotal = 0;
        // Numbers a set's type doesn't use are 0 or null, so they add nothing.
        for (ExerciseSet set : sets) {
            uniqueExercises.add(set.getExerciseId());
            repsTotal += set.getReps();
            volumeTotal += set.getWeight() * set.getReps();
            if (set.getDurationSeconds() != null) durationTotal += set.getDurationSeconds();
            if (set.getDistanceKm() != null) distanceTotal += set.getDistanceKm();
        }

        SessionTotals totals = new SessionTotals();
        totals.setExercises(uniqueExercises.size());
        totals.setSets(sets.size());
        totals.setReps(repsTotal);
        totals.setVolume(volumeTotal);
        totals.setDurationSeconds(durationTotal);
        totals.setDistanceKm(distanceTotal);
        totals.setDate(previous.get().getDate());
        return Optional.of(totals);
    }

    public List<ExerciseSet> findSetsBySession(Long sessionId) {
        lookups.ownedSession(sessionId);
        return exerciseSetRepository.findBySession_Id(sessionId);
    }

    public List<ExerciseSet> findLastSets(Long workoutId, Long exerciseId, Long beforeSessionId) {
        if (workoutRepository.findByIdAndUserId(workoutId, CurrentUser.id()).isEmpty()) {
            return Collections.emptyList();
        }
        Optional<Exercise> exercise = exerciseRepository.findUsable(exerciseId, CurrentUser.id());
        if (exercise.isEmpty()) {
            return Collections.emptyList();
        }
        Optional<Before> before = before(beforeSessionId);
        if (before.isEmpty()) {
            return Collections.emptyList();
        }
        return lastSets(workoutId, exercise.get(), before.get(), beforeSessionId);
    }

    // findLastSets with the workout, the exercise and the anchor already checked.
    private List<ExerciseSet> lastSets(Long workoutId, Exercise exercise, Before before, Long beforeSessionId) {
        return exerciseSetRepository.findLastSetsForExercise(
            workoutId, exercise.getId(), exercise.getLogType(), beforeSessionId, before.date());
    }

    /* The live workout's "last time" hints when it opens (GET start-data),
       for the workout's exercises (already the account's: the workout is):
       each one's sets last time in this workout, and for one never done
       here, its last time in any workout (null if none). The anchor and
       the exercises are looked up once, not per exercise. */
    public record StartHints(Map<Long, List<ExerciseSet>> lastSets, Map<Long, LastDone> lastDone) {}

    @Transactional(readOnly = true)
    public StartHints startHints(Long workoutId, List<Exercise> exercises, Long beforeSessionId) {
        Map<Long, List<ExerciseSet>> lastSets = new LinkedHashMap<>();
        Map<Long, LastDone> lastDone = new LinkedHashMap<>();
        Optional<Before> before = before(beforeSessionId);
        Map<Long, Exercise> usable = usable(exercises.stream().map(Exercise::getId).toList());
        for (Exercise e : exercises) {
            Exercise ex = usable.get(e.getId());
            List<ExerciseSet> sets = ex == null || before.isEmpty() ? List.of() : lastSets(workoutId, ex, before.get(), beforeSessionId);
            lastSets.put(e.getId(), sets);
            if (sets.isEmpty()) {
                lastDone.put(e.getId(), ex == null || before.isEmpty() ? null : lastDone(ex, before.get(), beforeSessionId).orElse(null));
            }
        }
        return new StartHints(lastSets, lastDone);
    }

    // The account's usable exercises among these ids (deleted ones too, as
    // findUsable), in one query.
    private Map<Long, Exercise> usable(Collection<Long> ids) {
        Map<Long, Exercise> byId = new HashMap<>();
        if (ids.isEmpty()) return byId;
        for (Exercise e : exerciseRepository.findAllUsable(ids, CurrentUser.id())) byId.put(e.getId(), e);
        return byId;
    }

    /* The sets of the last time the exercise was done in any workout, and
       where: for an exercise with no history in the workout being done
       (added, or swapped in), so the live workout still has "last time"
       hints and can say they come from elsewhere. Empty if never done (or
       never as its current type). beforeSessionId: as in findLastSets. */
    @Transactional(readOnly = true)
    public Optional<LastDone> findLastDone(Long exerciseId, Long beforeSessionId) {
        Optional<Exercise> exercise = exerciseRepository.findUsable(exerciseId, CurrentUser.id());
        if (exercise.isEmpty()) return Optional.empty();
        Optional<Before> before = before(beforeSessionId);
        if (before.isEmpty()) return Optional.empty();
        return lastDone(exercise.get(), before.get(), beforeSessionId);
    }

    private Optional<LastDone> lastDone(Exercise exercise, Before before, Long beforeSessionId) {
        List<ExerciseSet> sets = exerciseSetRepository.findLastSetsInAnyWorkout(
            CurrentUser.id(), exercise.getId(), exercise.getLogType(), beforeSessionId, before.date());
        if (sets.isEmpty()) return Optional.empty();
        Session session = sets.get(0).getSession();
        Workout workout = session.getWorkout();
        return Optional.of(new LastDone(session.getId(), session.getDate(),
            workout != null ? workout.getId() : null, workout != null ? workout.getName() : null, sets));
    }

    public record LastDone(Long sessionId, LocalDate date, Long workoutId, String workoutName, List<ExerciseSet> sets) {}

    /* Last time's videos (the iPhone app keeps them by set id): for each
       exercise and each set position (set 1, 2, … and, one side at a
       time, L1, R1, …), the newest of the given sets (those with a video)
       at that position, so a set row can play the last video filmed for
       it even when last time wasn't filmed. Like the "last time" hints:
       in this workout's finished sessions, or in any workout's when the
       exercise was never done in this one; only its current type; before
       beforeSessionId when resuming. An exercise with none is left out. */
    public record LastVideo(Long setId, Side side, int position, LocalDate date) {}

    @Transactional(readOnly = true)
    public Map<Long, List<LastVideo>> findLastVideos(Long workoutId, List<Long> exerciseIds, List<Long> setIds, Long beforeSessionId) {
        Map<Long, List<LastVideo>> out = new LinkedHashMap<>();
        if (setIds.isEmpty() || workoutRepository.findByIdAndUserId(workoutId, CurrentUser.id()).isEmpty()) return out;
        Optional<Before> before = before(beforeSessionId);
        if (before.isEmpty()) return out;
        Set<Long> wanted = new LinkedHashSet<>(exerciseIds);
        wanted.remove(null);
        Map<Long, Exercise> usable = usable(wanted);
        for (Long exerciseId : wanted) {
            Exercise exercise = usable.get(exerciseId);
            if (exercise == null) continue;
            LogType type = exercise.getLogType();
            boolean doneHere = !lastSets(workoutId, exercise, before.get(), beforeSessionId).isEmpty();
            List<ExerciseSet> filmed = exerciseSetRepository.findVideoCandidates(setIds, exerciseId, type,
                CurrentUser.id(), doneHere ? workoutId : null, beforeSessionId, before.get().date());
            if (filmed.isEmpty()) continue;
            List<Long> sessionIds = filmed.stream().map(s -> s.getSession().getId()).distinct().toList();
            // Each set's position in its session, counted per side.
            Map<Long, Integer> positions = new HashMap<>();
            Map<SessionSide, Integer> counts = new HashMap<>();
            for (ExerciseSet s : exerciseSetRepository.findInSessionsForExercise(sessionIds, exerciseId, type)) {
                positions.put(s.getId(), counts.merge(new SessionSide(s.getSession().getId(), s.getSide()), 1, Integer::sum));
            }
            // Newest session first: the first at a position wins.
            Map<SidePosition, LastVideo> newest = new LinkedHashMap<>();
            for (ExerciseSet s : filmed) {
                Integer position = positions.get(s.getId());
                if (position == null) continue;
                newest.putIfAbsent(new SidePosition(s.getSide(), position),
                    new LastVideo(s.getId(), s.getSide(), position, s.getSession().getDate()));
            }
            List<LastVideo> videos = new ArrayList<>(newest.values());
            videos.sort((a, b) -> a.side() != b.side()
                ? String.valueOf(a.side()).compareTo(String.valueOf(b.side()))
                : Integer.compare(a.position(), b.position()));
            out.put(exerciseId, videos);
        }
        return out;
    }

    // A set's place: per session and side, and per side and position.
    private record SessionSide(Long sessionId, Side side) {}
    private record SidePosition(Side side, int position) {}

    // "Before this session": its date, so only earlier times count (date
    // null when no session was given). Empty if it isn't one of the
    // account's sessions: then there's no last time to show.
    private record Before(LocalDate date) {}

    private Optional<Before> before(Long beforeSessionId) {
        if (beforeSessionId == null) return Optional.of(new Before(null));
        return sessionRepository.findByIdAndUserId(beforeSessionId, CurrentUser.id())
            .map(anchor -> new Before(anchor.getDate()));
    }
}
