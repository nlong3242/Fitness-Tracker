-- Other names a built-in exercise goes by ("Bench Press, Flat Bench"), so
-- the library and picker find it by them too. Custom exercises have none.
-- The loader (BuiltInExercises) fills them in at start-up.
alter table exercise add column also_called varchar(500);
