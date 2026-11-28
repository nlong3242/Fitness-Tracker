-- Primary and secondary muscle groups, each a list ("Chest, Triceps").
-- Until now one column held the main muscle first, then the others it
-- works ("Lats, Biceps"): the first stays primary, the rest move to the
-- new column. The loader (BuiltInExercises) sets the built-ins again at
-- start-up the same way.
alter table exercise add column secondary_muscle_groups varchar(255);

update exercise set
    secondary_muscle_groups = trim(substring(primary_muscle_groups from position(',' in primary_muscle_groups) + 1)),
    primary_muscle_groups = trim(substring(primary_muscle_groups from 1 for position(',' in primary_muscle_groups) - 1))
where position(',' in primary_muscle_groups) > 0;
