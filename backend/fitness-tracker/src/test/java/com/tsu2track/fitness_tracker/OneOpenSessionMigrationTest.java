package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import javax.sql.DataSource;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import com.zaxxer.hikari.HikariDataSource;

/* V26: one open session per account. Real data may already have several
   open for one account, so the migration first finishes all but the newest
   (keeping their sets, adding the history snapshot Finish would), then adds
   the rule. Run on a database of its own, built to V25 with rows set up
   the old way and then migrated, on whichever database the tests use (H2,
   or Postgres with -Ppostgres). */
@SpringBootTest
class OneOpenSessionMigrationTest {

    @Autowired DataSource appDataSource;

    private DriverManagerDataSource db;
    private JdbcTemplate jdbc;
    private String pgDatabase;   // the throwaway Postgres database, dropped after

    @BeforeEach
    void freshDatabaseAtV25() {
        String url = ((HikariDataSource) appDataSource).getJdbcUrl();
        String vendor;
        if (url.startsWith("jdbc:postgresql:")) {
            vendor = "postgresql";
            pgDatabase = "v26_" + UUID.randomUUID().toString().replace("-", "");
            new JdbcTemplate(appDataSource).execute("create database " + pgDatabase);
            db = new DriverManagerDataSource(url.replaceFirst("/postgres(\\?|$)", "/" + pgDatabase + "$1"),
                "postgres", "postgres");
        } else {
            vendor = "h2";
            db = new DriverManagerDataSource("jdbc:h2:mem:v26-" + UUID.randomUUID() + ";DB_CLOSE_DELAY=-1");
        }
        jdbc = new JdbcTemplate(db);
        flyway(vendor, "25").migrate();
        this.vendor = vendor;
    }

    private String vendor;

    @AfterEach
    void dropIt() {
        if (pgDatabase != null) {
            new JdbcTemplate(appDataSource).execute("drop database " + pgDatabase + " with (force)");
        } else {
            jdbc.execute("shutdown");
        }
    }

    private Flyway flyway(String vendor, String target) {
        return Flyway.configure().dataSource(db)
            .locations("classpath:db/migration/common", "classpath:db/migration/" + vendor)
            .target(target).load();
    }

    @Test
    void extraOpenSessionsAreFinishedAndOnlyTheNewestStaysOpen() {
        long ann = user("ann@example.com");
        long bob = user("bob@example.com");
        long workout = insert("insert into workout (name, user_id) values ('Upper', " + ann + ")");
        long bench = insert("insert into exercise (name, category, deleted, user_id, log_type)"
            + " values ('Bench', 'CHEST', false, " + ann + ", 'WEIGHT_REPS')");
        long row = insert("insert into exercise (name, category, deleted, user_id, log_type)"
            + " values ('Row', 'BACK', false, " + ann + ", 'WEIGHT_REPS')");
        Instant idle = Instant.parse("2026-11-20T09:30:00Z");

        // Ann: two open on the 20th, one on the 22nd (the newest), one finished.
        long older = session(ann, workout, "2026-11-20", false, idle);
        long sameDay = session(ann, workout, "2026-11-20", false, idle);
        long newest = session(ann, workout, "2026-11-22", false, idle);
        long done = session(ann, workout, "2026-11-19", true, idle);
        set(older, row, 50);
        set(older, bench, 100);
        set(older, row, 55);
        set(newest, bench, 80);
        // Bob's single open one, and two from before accounts (no owner).
        long bobs = session(bob, workout, "2026-11-01", false, idle);
        long unownedA = session(null, workout, "2026-11-01", false, idle);
        long unownedB = session(null, workout, "2026-11-02", false, idle);

        flyway(vendor, "26").migrate();

        assertThat(open(ann)).containsExactly(newest);
        assertThat(open(bob)).containsExactly(bobs);
        assertThat(jdbc.queryForList("select id from session where user_id is null and finished = false order by id",
            Long.class)).containsExactly(unownedA, unownedB);
        for (long closed : List.of(older, sameDay)) {
            assertThat(jdbc.queryForObject("select finished_at from session where id = ?", Timestamp.class, closed)
                .toInstant()).isEqualTo(idle);
        }
        // Nothing deleted: the sets stay, and the finished one got its
        // snapshot (exercises in order of their first set).
        assertThat(jdbc.queryForObject("select count(*) from exercise_set", Long.class)).isEqualTo(4);
        assertThat(jdbc.queryForList("select name from session_exercise where session_id = ? order by position",
            String.class, older)).containsExactly("Row", "Bench");
        assertThat(jdbc.queryForObject("select count(*) from session_exercise where session_id in (?, ?, ?)",
            Long.class, sameDay, newest, done)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from session", Long.class)).isEqualTo(7);

        // The rule: a second open one for an account is refused; finishing
        // the open one makes room again; other accounts aren't affected.
        assertThatThrownBy(() -> session(ann, workout, "2026-11-23", false, idle))
            .isInstanceOf(DataIntegrityViolationException.class);
        session(ann, workout, "2026-11-23", true, idle);
        jdbc.update("update session set finished = true where id = ?", newest);
        long next = session(ann, workout, "2026-11-23", false, idle);
        assertThat(open(ann)).containsExactly(next);
        session(null, workout, "2026-11-03", false, idle);
    }

    @Test
    void anEmptyDatabaseMigratesToo() {
        flyway(vendor, "26").migrate();
        assertThat(jdbc.queryForObject("select count(*) from session", Long.class)).isZero();
    }

    // ----- helpers -----

    private List<Long> open(long userId) {
        return jdbc.queryForList("select id from session where user_id = ? and finished = false order by id",
            Long.class, userId);
    }

    private long user(String email) {
        return insert("insert into app_user (email, password_hash, created_at) values ('" + email
            + "', 'x', current_timestamp)");
    }

    private long session(Long userId, long workout, String date, boolean finished, Instant lastActivity) {
        jdbc.update("insert into session (date, finished, workout_id, user_id, last_activity_at, started_at)"
            + " values (cast(? as date), ?, ?, ?, ?, ?)",
            date, finished, workout, userId, Timestamp.from(lastActivity), Timestamp.from(lastActivity.minusSeconds(3600)));
        return jdbc.queryForObject("select max(id) from session", Long.class);
    }

    private void set(long session, long exercise, double weight) {
        jdbc.update("insert into exercise_set (weight, reps, exercise_id, session_id, log_type)"
            + " values (?, 5, ?, ?, 'WEIGHT_REPS')", weight, exercise, session);
    }

    private long insert(String sql) {
        jdbc.update(sql);
        String table = sql.substring("insert into ".length(), sql.indexOf(' ', "insert into ".length()));
        return jdbc.queryForObject("select max(id) from " + table, Long.class);
    }
}
