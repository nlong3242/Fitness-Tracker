-- Deleting a session used to unlink it from its calendar entry but leave
-- the entry Done, so the calendar showed a workout that wasn't there any
-- more. Done entries are only ever made with their session, so one without
-- is left over from a delete: undone as deleting does now (SessionService
-- deleteSession) - a repeating plan's day back to planned, any other gone.
update scheduled_workout set status = 'PLANNED'
    where status = 'COMPLETED' and session_id is null and repeat_date is not null;
delete from scheduled_workout
    where status = 'COMPLETED' and session_id is null;
