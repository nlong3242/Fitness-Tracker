-- Postgres copy of h2/V11__other_category.sql: an Other category, for
-- exercises that fit none of the muscle groups (here and in the
-- past-session copies). The category columns are varchars with a check
-- (postgresql/V1), so the check is widened instead of the enum.
alter table exercise drop constraint ck_exercise_category;
alter table exercise add constraint ck_exercise_category
    check (category in ('ARMS','BACK','CHEST','CORE','LEGS','SHOULDERS','OTHER'));
alter table session_exercise drop constraint ck_session_exercise_category;
alter table session_exercise add constraint ck_session_exercise_category
    check (category in ('ARMS','BACK','CHEST','CORE','LEGS','SHOULDERS','OTHER'));
