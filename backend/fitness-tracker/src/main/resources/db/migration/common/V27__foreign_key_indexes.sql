-- Indexes on the columns other tables are looked up or deleted by.
-- Postgres doesn't index a foreign key by itself (H2 does), so without
-- these, Home's latest PR on a 5,000-session account took ~21 s on
-- Postgres. On H2 they sit next to its own foreign-key indexes, which is
-- harmless. Columns already led by a primary key, unique constraint or
-- index (body_weight, weekly_goal_change, repeat_day_cleared,
-- workout_repeat, workout_exercise.workout_id, note/hidden user_id) are
-- left out.
create index if not exists ix_exercise_user on exercise (user_id);
create index if not exists ix_workout_user on workout (user_id);
create index if not exists ix_session_user on session (user_id);
create index if not exists ix_session_workout on session (workout_id);
create index if not exists ix_exercise_set_session on exercise_set (session_id);
create index if not exists ix_exercise_set_exercise on exercise_set (exercise_id);
create index if not exists ix_session_exercise_session on session_exercise (session_id);
create index if not exists ix_session_exercise_exercise on session_exercise (exercise_id);
create index if not exists ix_scheduled_workout_user on scheduled_workout (user_id);
create index if not exists ix_scheduled_workout_workout on scheduled_workout (workout_id);
create index if not exists ix_scheduled_workout_session on scheduled_workout (session_id);
create index if not exists ix_workout_exercise_exercise on workout_exercise (exercise_id);
create index if not exists ix_auth_token_user on auth_token (user_id);
create index if not exists ix_exercise_note_exercise on exercise_note (exercise_id);
create index if not exists ix_exercise_hidden_exercise on exercise_hidden (exercise_id);
