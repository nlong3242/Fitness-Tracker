-- Whether logging a set starts the rest timer (Settings → Timers).
-- Null = on, as before this.
alter table user_profile add column rest_timer_on boolean;
