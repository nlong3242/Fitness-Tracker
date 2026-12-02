-- The one-side rest (Settings): a shorter rest after the first side of a
-- one-sided set, before the other side. Null seconds = 0:30; null on = on.
alter table user_profile add column side_rest_seconds integer;
alter table user_profile add column side_rest_on boolean;
