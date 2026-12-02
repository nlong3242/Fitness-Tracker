package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import com.tsu2track.fitness_tracker.service.BuiltInExercises.Entry;

import tools.jackson.databind.ObjectMapper;

/* The real built-in file (builtin-exercises.json, written by
   exercise-list/export-json.cjs) against what the app can show: every
   muscle and equipment value is one the front end lists (config.js
   MUSCLES and EQUIPMENT, so the library's filters and the edit page find
   them), every category and log type is one the backend knows, and each
   has cues. No Spring: it only reads files. */
class BuiltInFileTest {

    private static List<Entry> entries;
    private static String config;

    @BeforeAll
    static void read() throws Exception {
        try (InputStream in = BuiltInFileTest.class.getResourceAsStream("/builtin-exercises.json")) {
            entries = List.of(new ObjectMapper().readValue(in, Entry[].class));
        }
        // Tests run in backend/fitness-tracker.
        config = Files.readString(Path.of("../../frontend/src/config.js"));
    }

    @Test
    void theWholeListIsThere() {
        assertThat(entries).hasSize(883);
        Set<String> ids = new HashSet<>();
        Set<String> names = new HashSet<>();
        for (Entry e : entries) {
            assertThat(ids.add(e.id())).as("id listed once: " + e.id()).isTrue();
            assertThat(names.add(e.name().toLowerCase())).as("name listed once: " + e.name()).isTrue();
        }
    }

    @Test
    void musclesAndEquipmentAreOnesTheAppLists() {
        List<String> muscles = listIn("MUSCLES");
        List<String> equipment = listIn("EQUIPMENT");
        for (Entry e : entries) {
            assertThat(e.muscles()).as(e.id() + " muscles").isNotEmpty();
            assertThat(muscles).as(e.id() + " muscles").containsAll(e.muscles());
            assertThat(equipment).as(e.id() + " equipment").contains(e.equipment());
        }
    }

    @Test
    void categoriesLogTypesAndCuesAreSound() {
        for (Entry e : entries) {
            ExerciseCategory.valueOf(e.category());
            LogType.valueOf(e.logType());
            assertThat(e.level()).as(e.id()).isIn("Beginner", "Intermediate", "Advanced");
            assertThat(e.type()).as(e.id()).isIn("Compound", "Isolation", "Isometric");
            assertThat(e.cues()).as(e.id() + " cues").hasSizeBetween(3, 4);
            assertThat(String.join("\n", e.cues()).length()).as(e.id()).isLessThanOrEqualTo(4000);
            if ("CARDIO".equals(e.category())) assertThat(e.logType()).as(e.id()).isIn("DISTANCE_TIME", "TIME");
        }
    }

    @Test
    void carriesAndSledsAreLoggedAsWeightAndDistance() {
        assertThat(entries.stream().filter(e -> "WEIGHT_DISTANCE".equals(e.logType())).map(Entry::id))
            .containsExactlyInAnyOrder("farmers-carry", "suitcase-carry", "overhead-carry", "sandbag-carry",
                "sled-push", "sled-pull", "trap-bar-carry");
    }

    // The strings of `export const NAME = [ ... ];` in config.js.
    private static List<String> listIn(String name) {
        Matcher block = Pattern.compile("export const " + name + " = \\[(.*?)\\];", Pattern.DOTALL).matcher(config);
        assertThat(block.find()).as(name + " in config.js").isTrue();
        List<String> out = new ArrayList<>();
        Matcher item = Pattern.compile("\"([^\"]+)\"").matcher(block.group(1));
        while (item.find()) out.add(item.group(1));
        return out;
    }
}
