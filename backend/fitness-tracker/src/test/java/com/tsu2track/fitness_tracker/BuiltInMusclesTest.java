package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

import com.tsu2track.fitness_tracker.service.BuiltInExercises;
import com.tsu2track.fitness_tracker.service.BuiltInExercises.Entry;

/* The built-ins' muscles as the app lists them (frontend config.js
   MUSCLES): the dataset's "middle back" isn't one of them (rows are
   Lats, a shrug Traps) and "lower back" is the Erectors. */
class BuiltInMusclesTest {

    private static List<String> of(String name, String... muscles) {
        return BuiltInExercises.musclesOf(new Entry("x", name, "strength", null, null, null, List.of(muscles), null));
    }

    @Test
    void middleBackRowsAreLats() {
        assertThat(of("Seated Cable Rows", "middle back")).containsExactly("Lats");
    }

    @Test
    void theMiddleBackShrugIsTraps() {
        assertThat(of("Middle Back Shrug", "middle back")).containsExactly("Traps");
    }

    @Test
    void lowerBackIsErectors() {
        assertThat(of("Hyperextensions (Back Extensions)", "lower back")).containsExactly("Erectors");
    }

    @Test
    void othersAreCapitalisedAndListedOnce() {
        assertThat(of("Pull Thing", "lats", "middle back", "biceps")).containsExactly("Lats", "Biceps");
    }
}
