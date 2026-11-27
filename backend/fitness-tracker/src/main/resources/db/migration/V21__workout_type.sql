-- What kind of workout it is (Push, Upper, Full body, ...), shown as a tag
-- on the Workouts tab. Every workout starts UNCATEGORISED; the user picks
-- one on the workout's page. Values: WorkoutType.
alter table workout add column workout_type varchar(20) default 'UNCATEGORISED' not null;
