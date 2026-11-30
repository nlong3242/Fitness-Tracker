package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;

/* V30 splits "Machine": cardio ones become "Cardio machine", the rest
   "Pin-loaded machine"; other equipment is left alone. It ran on an empty
   test database, so its updates are run again here on rows set up the old
   way. */
@SpringBootTest
@Transactional
class MachineEquipmentMigrationTest {

    @Autowired JdbcTemplate jdbc;

    @Test
    void machineSplitsIntoCardioAndPinLoaded() throws Exception {
        long treadmill = anyExerciseId(0);
        long legCurl = anyExerciseId(1);
        long press = anyExerciseId(2);
        set(treadmill, "CARDIO", "Machine");
        set(legCurl, "LEGS", "Machine");
        set(press, "CHEST", "Barbell");

        for (String update : updateStatements()) jdbc.update(update);

        assertThat(equipment(treadmill)).isEqualTo("Cardio machine");
        assertThat(equipment(legCurl)).isEqualTo("Pin-loaded machine");
        assertThat(equipment(press)).isEqualTo("Barbell");
    }

    // The migration's update statements, as written in the file.
    private static List<String> updateStatements() throws Exception {
        String sql = new ClassPathResource("db/migration/common/V30__machine_equipment.sql")
            .getContentAsString(StandardCharsets.UTF_8);
        return Arrays.stream(sql.split(";"))
            .map(s -> s.substring(Math.max(0, s.indexOf("update exercise"))).trim())
            .filter(s -> s.startsWith("update exercise"))
            .toList();
    }

    private long anyExerciseId(int offset) {
        return jdbc.queryForObject("select id from exercise order by id limit 1 offset " + offset, Long.class);
    }

    private void set(long id, String category, String equipment) {
        jdbc.update("update exercise set category = ?, equipment = ? where id = ?", category, equipment, id);
    }

    private String equipment(long id) {
        return jdbc.queryForObject("select equipment from exercise where id = ?", String.class, id);
    }
}
