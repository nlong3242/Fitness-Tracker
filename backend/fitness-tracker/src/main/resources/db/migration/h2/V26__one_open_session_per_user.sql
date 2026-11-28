-- One workout in progress per account, kept by the database, so two
-- starts at the same moment (a double tap, two devices) can't both make
-- one. SessionController answers the loser with 409 and the open one.
-- postgresql/V26 is the same, with a partial unique index instead.

-- 1. An account may already have more than one open: keep its newest
--    (latest date, then highest id: the one /sessions/unfinished offers)
--    and finish the others. Nothing is deleted. Each one finished here
--    first gets a history snapshot of the exercises it has sets for, as
--    V2 did and as Finish would (in order of their first set).
insert into session_exercise
    (session_id, exercise_id, position, name, category,
     primary_muscle_groups, exercise_type, cues, unilateral, log_type)
select
    fs.session_id,
    fs.exercise_id,
    row_number() over (partition by fs.session_id order by fs.first_set_id) - 1,
    e.name, e.category, e.primary_muscle_groups, e.exercise_type,
    e.cues, e.unilateral, e.log_type
from (
    select es.session_id, es.exercise_id, min(es.id) as first_set_id
    from exercise_set es
    join session s on s.id = es.session_id
    where es.exercise_id is not null
      and s.finished = false
      and s.user_id is not null
      and exists (
          select 1 from session n
          where n.user_id = s.user_id and n.finished = false
            and (coalesce(n.date, date '1900-01-01') > coalesce(s.date, date '1900-01-01')
                 or (coalesce(n.date, date '1900-01-01') = coalesce(s.date, date '1900-01-01') and n.id > s.id)))
    group by es.session_id, es.exercise_id
) fs
join exercise e on e.id = fs.exercise_id
where not exists (
    select 1 from session_exercise se where se.session_id = fs.session_id
);

-- Its end time is its last activity (as auto-end would make it).
update session s
set finished = true,
    finished_at = coalesce(s.finished_at, s.last_activity_at, s.started_at)
where s.finished = false
  and s.user_id is not null
  and exists (
      select 1 from session n
      where n.user_id = s.user_id and n.finished = false
        and (coalesce(n.date, date '1900-01-01') > coalesce(s.date, date '1900-01-01')
             or (coalesce(n.date, date '1900-01-01') = coalesce(s.date, date '1900-01-01') and n.id > s.id)));

-- 2. The rule. H2 has no partial index, so a generated column holds the
--    owner only while the session is open (null once finished; nulls
--    don't clash) and a unique index goes on that. INVISIBLE keeps it out
--    of SELECT * and the JDBC column list, so Hibernate's validate and the
--    H2-to-Postgres move (tools/H2ToPostgres) see the same columns as on
--    Postgres.
alter table session add column open_user_id bigint invisible
    generated always as (case when finished then null else user_id end);
create unique index ux_session_one_open_per_user on session (open_user_id);
