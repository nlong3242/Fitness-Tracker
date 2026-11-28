package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

/* V25 moves everything after the first muscle into the new secondary
   column ("Lats, Biceps, Traps" → "Lats" + "Biceps, Traps"). It ran on an
   empty test database, so its update is run again here on rows set up the
   old way. */
@SpringBootTest
@Transactional
class MuscleSplitMigrationTest {

    @Autowired JdbcTemplate jdbc;

    @Test
    void theFirstMuscleStaysAndTheRestMoveToSecondary() throws Exception {
        long several = anyExerciseId(0);
        long one = anyExerciseId(1);
        long none = anyExerciseId(2);
        set(several, "Lats, Biceps, Traps");
        set(one, "Chest");
        set(none, null);

        jdbc.update(splitStatement());

        assertThat(muscles(several)).containsEntry("P", "Lats").containsEntry("S", "Biceps, Traps");
        assertThat(muscles(one)).containsEntry("P", "Chest").containsEntry("S", null);
        assertThat(muscles(none)).containsEntry("P", null).containsEntry("S", null);
    }

    // The migration's update statement, as written in the file.
    private static String splitStatement() throws Exception {
        String sql = new ClassPathResource("db/migration/common/V25__exercise_secondary_muscles.sql")
            .getContentAsString(StandardCharsets.UTF_8);
        String update = sql.substring(sql.indexOf("update exercise"));
        return update.substring(0, update.indexOf(';'));
    }

    private long anyExerciseId(int offset) {
        return jdbc.queryForObject("select id from exercise order by id limit 1 offset " + offset, Long.class);
    }

    private void set(long id, String muscles) {
        jdbc.update("update exercise set primary_muscle_groups = ?, secondary_muscle_groups = null where id = ?", muscles, id);
    }

    private Map<String, Object> muscles(long id) {
        return jdbc.queryForMap("select primary_muscle_groups as p, secondary_muscle_groups as s from exercise where id = ?", id);
    }
}
