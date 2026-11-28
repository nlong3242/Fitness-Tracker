# Moving the H2 data to Postgres

A one-off move of everything in an H2 database file (the PC's `data/fitness.mv.db`) into an
**empty** production Postgres (Railway). The tool is
`backend/fitness-tracker/src/test/java/com/tsu2track/fitness_tracker/tools/H2ToPostgres.java`.
It sits with the tests, so it never ships in the app's jar.

What it does, in order:

1. Runs Flyway on Postgres with the app's own migrations (`db/migration/common` plus
   `db/migration/postgresql`), so the schema is exactly what the app expects. If the schema is
   already there, this changes nothing.
2. Stops if the H2 file and Postgres are at different schema versions, or if any Postgres table
   other than `flyway_schema_history` has rows.
3. Copies every table in foreign-key order (parents first), ids included, in **one transaction**.
   If anything fails, Postgres is rolled back and stays empty.
4. Sets each identity sequence to `max(id) + 1`, so the app's next new row gets a free id.
5. Prints the row count of every table on both sides and fails if any differ.

It only prints counts, never row contents. It opens the H2 file read-only
(`ACCESS_MODE_DATA=r`), but **always point it at a copy**, never at `data/` itself.

## Before you start

- Java 25, and this repo checked out at the commit you are deploying. The tool's migrations must
  be the ones the server runs.
- The Postgres must be **empty**: created, but never started the app against. When the app starts
  it loads the built-in exercises, and then the database isn't empty any more. If the app already
  ran on it, drop and recreate the database (on Railway: remove the Postgres service's data, or make
  a new Postgres service) before you move the data.
- Stop the dev backend (port 8080), so the H2 file isn't changing while you copy it.

## Steps

### 1. Copy the H2 file

In PowerShell, from the repo root:

```powershell
New-Item -ItemType Directory -Force C:\tsu2track-move
Copy-Item backend\fitness-tracker\data\fitness.mv.db C:\tsu2track-move\fitness.mv.db
```

Keep the original as your backup. You'll only use the copy from here on.

The copy must be at the **same migration version** as the code you are deploying. If the code
has a newer migration than the file (for example `V26`), bring the copy up to date first. Start
the app on the copy once, then stop it with Ctrl+C:

```powershell
cd backend\fitness-tracker
$env:APP_DB_PATH = "C:\tsu2track-move\fitness"; $env:PORT = "8091"
.\mvnw spring-boot:run
```

### 2. Get the Postgres connection details

The tool runs on your PC, so it needs Postgres's **public** address. On Railway, open the
Postgres service, then **Variables**, and use the `DATABASE_PUBLIC_URL` values
(`postgresql://USER:PASSWORD@HOST:PORT/DATABASE`). Turn them into a JDBC URL:

```
jdbc:postgresql://HOST:PORT/DATABASE?sslmode=require
```

### 3. Run the move

From `backend/fitness-tracker`, in PowerShell:

```powershell
$env:MOVE_PG_URL      = "jdbc:postgresql://HOST:PORT/DATABASE?sslmode=require"
$env:MOVE_PG_USER     = "postgres"
$env:MOVE_PG_PASSWORD = "<the password>"
.\mvnw -q test-compile org.codehaus.mojo:exec-maven-plugin:3.5.1:java `
  "-Dexec.mainClass=com.tsu2track.fitness_tracker.tools.H2ToPostgres" `
  "-Dexec.classpathScope=test" `
  "-Dexec.args=C:\tsu2track-move\fitness.mv.db"
```

(The H2 login is the app's own: blank user and password. Set `MOVE_H2_USER` and `MOVE_H2_PASSWORD`
only if you changed that.)

It ends with a table like this, and then `Done: ...`:

```
table                          H2   Postgres
app_user                        1          1
exercise                      309        309
...
```

Any `<-- DIFFERENT` line, or an error, means the move failed. A copy error is rolled back
automatically. A count mismatch happens after the commit, so drop and recreate the Postgres,
then run the move again. Afterwards, clear the password from the shell:
`Remove-Item Env:MOVE_PG_PASSWORD`.

### 4. Start the app on Postgres

Set these on the app service (Railway: the app service, then **Variables**). Reference variables
keep them in step with the Postgres service, and the private network address is used here, not
the public one:

| Variable | Value |
|---|---|
| `SPRING_PROFILES_ACTIVE` | `prod` |
| `SPRING_DATASOURCE_URL` | `jdbc:postgresql://${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/${{Postgres.PGDATABASE}}` |
| `SPRING_DATASOURCE_USERNAME` | `${{Postgres.PGUSER}}` |
| `SPRING_DATASOURCE_PASSWORD` | `${{Postgres.PGPASSWORD}}` |

The `prod` profile (`application-prod.properties`) has no fallback. If one of these is missing,
the app fails at start-up instead of quietly making an H2 file. At start-up Flyway should log
`Schema "public" is up to date`.

### 5. Check it

- Log in with an existing account: your workouts, history and calendar are there.
- Make something new (a workout, or a set). It saves without a "duplicate key" error, which shows
  the sequences were reset.

## Rehearsing on your PC

You can run the same move against a local Postgres first. Any Postgres 16+ works, with the URL
`jdbc:postgresql://localhost:PORT/DATABASE`. The move was proven this way on an embedded
Postgres 17 (the one `./mvnw test -Ppostgres` uses), with the Phase 0 backup copy:

- every table's count matched;
- the next ids came out at max + 1;
- the app jar, started with `SPRING_PROFILES_ACTIVE=prod`, signed up a new account and made a
  workout, an exercise, a session and a set, with no id clashes.
