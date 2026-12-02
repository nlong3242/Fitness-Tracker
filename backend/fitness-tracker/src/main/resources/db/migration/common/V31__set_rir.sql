-- RIR (reps in reserve) on a set: how many more reps were left in the
-- tank, 0 to 10, on rep sets only (Weight & reps, Reps; SessionService
-- checks). Null = not recorded, which every existing set stays.
alter table exercise_set add column rir integer;
