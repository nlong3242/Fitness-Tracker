package com.tsu2track.fitness_tracker.service;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.tsu2track.fitness_tracker.Exercise;
import com.tsu2track.fitness_tracker.ExerciseCategory;
import com.tsu2track.fitness_tracker.ExerciseRepository;
import com.tsu2track.fitness_tracker.LogType;
import com.tsu2track.fitness_tracker.SessionRepository;

import tools.jackson.databind.ObjectMapper;

/* Fills in the built-in exercises at start-up from builtin-exercises.json
   (app.builtin-exercises; tests use a small file of their own): the app's
   own curated list, written by exercise-list/export-json.cjs from the
   reviewed batches. Every field is given, so nothing is guessed here.
   Each one is added once (matched on its id) and brought up to date on
   later starts, so a newer file just replaces the old one. One taken out
   of the file is hidden (deleted), not removed: people may have logged it;
   it comes back if the file has it again.
   A log type change waits while anyone has the exercise in a workout
   being done, as an edit does (ExerciseService).
   It runs once the app is set up but before the server takes requests,
   so the list never comes back without them; a broken file (an unknown
   category or log type, a missing name) stops the start. */
@Component
public class BuiltInExercises implements SmartInitializingSingleton {
    public record Entry(String id, String name, String category, List<String> muscles, String equipment,
                        String type, String level, String logType, boolean unilateral,
                        List<String> alsoCalled, List<String> cues) {}

    private static final int MAX_CUES = 4000;
    private static final int MAX_ALSO_CALLED = 500;

    private final ExerciseRepository exercises;
    private final SessionRepository sessions;
    private final ObjectMapper objectMapper;
    private final Resource file;
    private final TransactionTemplate transaction;

    public BuiltInExercises(ExerciseRepository exercises, SessionRepository sessions, ObjectMapper objectMapper,
                            @Value("${app.builtin-exercises}") Resource file,
                            PlatformTransactionManager transactions) {
        this.exercises = exercises;
        this.sessions = sessions;
        this.objectMapper = objectMapper;
        this.file = file;
        this.transaction = new TransactionTemplate(transactions);
    }

    @Override
    public void afterSingletonsInstantiated() {
        loadFile();
    }

    public void loadFile() {
        List<Entry> entries;
        try (InputStream in = file.getInputStream()) {
            entries = List.of(objectMapper.readValue(in, Entry[].class));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        transaction.executeWithoutResult(status -> load(entries));
    }

    /* The ones already there come in one query and are matched here. Only
       new ones are saved; the rest are changed in place, and only those
       that really changed get written when the transaction ends. */
    public void load(List<Entry> entries) {
        Map<String, Exercise> existing = new HashMap<>();
        for (Exercise e : exercises.findByBuiltInTrue()) existing.put(e.getSourceId(), e);
        List<Exercise> added = new ArrayList<>();
        Set<String> inFile = new HashSet<>();

        for (Entry entry : entries) {
            if (entry.id() == null || entry.name() == null || entry.name().isBlank()) {
                throw new IllegalStateException("A built-in exercise needs an id and a name: " + entry);
            }
            if (!inFile.add(entry.id())) throw new IllegalStateException("Built-in exercise listed twice: " + entry.id());
            ExerciseCategory category = ExerciseCategory.valueOf(entry.category());
            LogType logType = LogType.valueOf(entry.logType());

            Exercise exercise = existing.get(entry.id());
            if (exercise == null) {
                exercise = new Exercise();
                exercise.setLogType(logType);
                added.add(exercise);
            } else {
                changeLogType(exercise, logType);
            }
            exercise.setBuiltIn(true);
            exercise.setDeleted(false);
            exercise.setSourceId(entry.id());
            exercise.setName(entry.name());
            exercise.setCategory(category);
            // The file lists the main muscle first: it's the primary, the rest secondary.
            List<String> muscles = entry.muscles() == null ? List.of() : entry.muscles();
            exercise.setPrimaryMuscleGroups(joined(muscles.isEmpty() ? muscles : muscles.subList(0, 1), ", ", Integer.MAX_VALUE));
            exercise.setSecondaryMuscleGroups(joined(muscles.size() > 1 ? muscles.subList(1, muscles.size()) : List.of(), ", ", Integer.MAX_VALUE));
            exercise.setExerciseType(entry.type());
            exercise.setEquipment(entry.equipment());
            exercise.setLevel(entry.level());
            exercise.setUnilateral(entry.unilateral());
            exercise.setAlsoCalled(joined(entry.alsoCalled(), ", ", MAX_ALSO_CALLED));
            // One cue a line (the Overview lists them a point each).
            exercise.setCues(joined(entry.cues(), "\n", MAX_CUES));
        }
        // Taken out of the file: hidden from the library, history kept.
        for (Exercise e : existing.values()) {
            if (!inFile.contains(e.getSourceId())) e.setDeleted(true);
        }
        exercises.saveAll(added);
    }

    private void changeLogType(Exercise exercise, LogType wanted) {
        if (wanted == exercise.getLogType()) {
            exercise.setPendingLogType(null);
        } else if (sessions.existsOpenSessionWith(null, exercise.getId())) {
            exercise.setPendingLogType(wanted);
        } else {
            exercise.setLogType(wanted);
            exercise.setPendingLogType(null);
        }
    }

    // Null when there's nothing, cut to fit its column.
    private static String joined(List<String> parts, String separator, int max) {
        if (parts == null || parts.isEmpty()) return null;
        String s = String.join(separator, parts);
        return s.length() > max ? s.substring(0, max) : s;
    }
}
