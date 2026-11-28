package com.tsu2track.fitness_tracker.tools;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Types;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

import org.flywaydb.core.Flyway;

/* Copies every row of an H2 database file into an empty Postgres: the
   one-off move to production (deploy/h2-to-postgres.md has the steps).
   Kept with the tests so it is never shipped in the app's jar.

     1. Flyway builds (or checks) the Postgres schema from the app's own
        migrations, and both databases must be at the same version.
     2. Every Postgres table except Flyway's must be empty.
     3. Tables are copied in foreign-key order, ids included, in one
        transaction: a failure leaves Postgres as empty as it was.
     4. Each identity column's sequence is set to max(id) + 1, so the
        next row the app makes doesn't collide with a copied one.
     5. Row counts are compared table by table; any difference fails.

   Only counts are printed, never row contents.

   Usage: H2ToPostgres <path to the .mv.db file, a COPY>
   Postgres comes from MOVE_PG_URL (jdbc:postgresql://...), MOVE_PG_USER
   and MOVE_PG_PASSWORD; H2's login from MOVE_H2_USER and
   MOVE_H2_PASSWORD (both empty by default, as the app logs in). */
public final class H2ToPostgres {

    private static final String HISTORY = "flyway_schema_history";

    public static void main(String[] args) throws Exception {
        if (args.length != 1) fail("Usage: H2ToPostgres <path to a copy of the .mv.db file>");
        Path file = Path.of(args[0]).toAbsolutePath();
        if (!Files.isRegularFile(file) || !file.toString().endsWith(".mv.db")) fail("Not an H2 file: " + file);
        String h2Url = "jdbc:h2:file:" + file.toString().substring(0, file.toString().length() - ".mv.db".length())
            + ";IFEXISTS=TRUE;ACCESS_MODE_DATA=r";
        String pgUrl = env("MOVE_PG_URL", null);
        String pgUser = env("MOVE_PG_USER", null);
        String pgPassword = env("MOVE_PG_PASSWORD", null);

        System.out.println("Building the Postgres schema with Flyway...");
        Flyway.configure()
            .dataSource(pgUrl, pgUser, pgPassword)
            .locations("classpath:db/migration/common", "classpath:db/migration/postgresql")
            .load()
            .migrate();

        try (Connection h2 = DriverManager.getConnection(h2Url, env("MOVE_H2_USER", ""), env("MOVE_H2_PASSWORD", ""));
             Connection pg = DriverManager.getConnection(pgUrl, pgUser, pgPassword)) {
            String h2Version = schemaVersion(h2, "\"" + HISTORY + "\"");
            String pgVersion = schemaVersion(pg, HISTORY);
            if (!h2Version.equals(pgVersion)) {
                fail("The H2 file is at schema V" + h2Version + " but Postgres is at V" + pgVersion
                    + ". Bring the H2 copy up to date first (start the app once on it), then run this again.");
            }
            System.out.println("Both databases are at schema V" + pgVersion + ".");

            List<String> tables = tablesInForeignKeyOrder(pg);
            Map<String, Long> before = counts(pg, tables, false);
            before.forEach((table, rows) -> {
                if (rows != 0) fail("Postgres table " + table + " already has " + rows
                    + " rows. The move needs an empty database (only Flyway has run on it).");
            });

            pg.setAutoCommit(false);
            try {
                for (String table : tables) copy(h2, pg, table);
                resetSequences(pg, tables);
                pg.commit();
            } catch (Exception e) {
                pg.rollback();
                throw e;
            }

            Map<String, Long> h2Counts = counts(h2, tables, true);
            Map<String, Long> pgCounts = counts(pg, tables, false);
            boolean same = true;
            System.out.printf("%n%-22s %10s %10s%n", "table", "H2", "Postgres");
            for (String table : tables) {
                long a = h2Counts.get(table);
                long b = pgCounts.get(table);
                System.out.printf("%-22s %10d %10d%s%n", table, a, b, a == b ? "" : "   <-- DIFFERENT");
                same &= a == b;
            }
            if (!same) fail("Row counts differ (above). Postgres has the copy; drop and recreate it before trying again.");
            System.out.println("\nDone: every table has the same number of rows, and the id sequences are past the copied ids.");
        }
    }

    private static String schemaVersion(Connection db, String historyTable) throws SQLException {
        // The highest successful versioned migration (repeatables have no version).
        String sql = "select \"version\" from " + historyTable + " where \"success\" = true and \"version\" is not null";
        String latest = null;
        try (Statement st = db.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            while (rs.next()) {
                String v = rs.getString(1);
                if (latest == null || compareVersions(v, latest) > 0) latest = v;
            }
        }
        if (latest == null) fail("No Flyway history in " + db.getMetaData().getURL());
        return latest;
    }

    private static int compareVersions(String a, String b) {
        String[] x = a.split("\\.");
        String[] y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            long p = i < x.length ? Long.parseLong(x[i]) : 0;
            long q = i < y.length ? Long.parseLong(y[i]) : 0;
            if (p != q) return Long.compare(p, q);
        }
        return 0;
    }

    // Postgres's tables (public schema), each after every table it points at.
    private static List<String> tablesInForeignKeyOrder(Connection pg) throws SQLException {
        DatabaseMetaData meta = pg.getMetaData();
        Map<String, Set<String>> parents = new TreeMap<>();
        try (ResultSet rs = meta.getTables(null, "public", "%", new String[] {"TABLE"})) {
            while (rs.next()) {
                String table = rs.getString("TABLE_NAME");
                if (!table.equals(HISTORY)) parents.put(table, new LinkedHashSet<>());
            }
        }
        for (String table : parents.keySet()) {
            try (ResultSet rs = meta.getImportedKeys(null, "public", table)) {
                while (rs.next()) {
                    String parent = rs.getString("PKTABLE_NAME");
                    if (!parent.equals(table)) parents.get(table).add(parent);
                }
            }
        }
        List<String> order = new ArrayList<>();
        while (order.size() < parents.size()) {
            boolean progressed = false;
            for (Map.Entry<String, Set<String>> e : parents.entrySet()) {
                if (!order.contains(e.getKey()) && order.containsAll(e.getValue())) {
                    order.add(e.getKey());
                    progressed = true;
                }
            }
            if (!progressed) fail("The foreign keys form a cycle; can't pick a copy order.");
        }
        return order;
    }

    private static void copy(Connection h2, Connection pg, String table) throws SQLException {
        Map<String, Integer> pgColumns = columns(pg, "public", table);
        Map<String, Integer> h2Columns = columns(h2, "PUBLIC", table.toUpperCase());
        Map<String, Integer> h2Types = new LinkedHashMap<>();
        h2Columns.forEach((name, type) -> h2Types.put(name.toLowerCase(), type));
        if (!h2Types.keySet().equals(pgColumns.keySet())) {
            fail("Table " + table + " has different columns. H2: " + h2Types.keySet() + ", Postgres: " + pgColumns.keySet());
        }

        List<String> cols = new ArrayList<>(pgColumns.keySet());
        StringBuilder select = new StringBuilder("select ");
        StringBuilder insert = new StringBuilder("insert into " + table + " (");
        StringBuilder values = new StringBuilder(") values (");
        for (int i = 0; i < cols.size(); i++) {
            String sep = i == 0 ? "" : ", ";
            select.append(sep).append('"').append(cols.get(i).toUpperCase()).append('"');
            insert.append(sep).append('"').append(cols.get(i)).append('"');
            values.append(sep).append('?');
        }
        select.append(" from \"").append(table.toUpperCase()).append("\" order by 1");

        long rows = 0;
        try (Statement read = h2.createStatement();
             ResultSet rs = read.executeQuery(select.toString());
             PreparedStatement write = pg.prepareStatement(insert.append(values).append(')').toString())) {
            while (rs.next()) {
                for (int i = 0; i < cols.size(); i++) {
                    int pgType = pgColumns.get(cols.get(i));
                    Object value = read(rs, i + 1, h2Types.get(cols.get(i)), pgType);
                    if (value == null) write.setNull(i + 1, pgType);
                    else write.setObject(i + 1, value);
                }
                write.addBatch();
                if (++rows % 500 == 0) write.executeBatch();
            }
            write.executeBatch();
        }
        System.out.printf("Copied %-22s %8d rows%n", table, rows);
    }

    /* Dates and times as java.time values, so nothing passes through the
       PC's time zone on the way (a daylight-saving gap could shift a plain
       java.sql.Timestamp). H2's enum columns are text in Postgres. */
    private static Object read(ResultSet rs, int i, int h2Type, int pgType) throws SQLException {
        return switch (h2Type) {
            case Types.DATE -> rs.getObject(i, LocalDate.class);
            case Types.TIMESTAMP -> rs.getObject(i, LocalDateTime.class);
            case Types.TIMESTAMP_WITH_TIMEZONE -> rs.getObject(i, OffsetDateTime.class);
            default -> pgType == Types.VARCHAR ? rs.getString(i) : rs.getObject(i);
        };
    }

    private static Map<String, Integer> columns(Connection db, String schema, String table) throws SQLException {
        Map<String, Integer> cols = new LinkedHashMap<>();
        try (ResultSet rs = db.getMetaData().getColumns(null, schema, table, "%")) {
            while (rs.next()) cols.put(rs.getString("COLUMN_NAME"), rs.getInt("DATA_TYPE"));
        }
        if (cols.isEmpty()) fail("No table " + table + " in " + db.getMetaData().getURL());
        return cols;
    }

    private static void resetSequences(Connection pg, List<String> tables) throws SQLException {
        String find = "select column_name from information_schema.columns"
            + " where table_schema = 'public' and table_name = ? and is_identity = 'YES'";
        for (String table : tables) {
            try (PreparedStatement ps = pg.prepareStatement(find)) {
                ps.setString(1, table);
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        String col = rs.getString(1);
                        // Next value = max + 1 (or 1 when empty): is_called = false.
                        String reset = "select setval(pg_get_serial_sequence('" + table + "', '" + col + "'),"
                            + " coalesce((select max(\"" + col + "\") from " + table + "), 0) + 1, false)";
                        try (Statement st = pg.createStatement(); ResultSet next = st.executeQuery(reset)) {
                            next.next();
                            System.out.printf("Sequence %-22s next id %d%n", table + "." + col, next.getLong(1));
                        }
                    }
                }
            }
        }
    }

    private static Map<String, Long> counts(Connection db, List<String> tables, boolean h2) throws SQLException {
        Map<String, Long> counts = new LinkedHashMap<>();
        for (String table : tables) {
            String name = h2 ? "\"" + table.toUpperCase() + "\"" : table;
            try (Statement st = db.createStatement(); ResultSet rs = st.executeQuery("select count(*) from " + name)) {
                rs.next();
                counts.put(table, rs.getLong(1));
            }
        }
        return counts;
    }

    private static String env(String name, String fallback) {
        String value = System.getenv(name);
        if (value != null && !value.isEmpty()) return value;
        if (fallback == null) fail("Set " + name + " (see deploy/h2-to-postgres.md).");
        return fallback;
    }

    private static void fail(String message) {
        throw new IllegalStateException(message);
    }

    private H2ToPostgres() {
    }
}
