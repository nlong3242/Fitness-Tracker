import { state, clearCurrentSession, findWorkout } from "./state.js";
import { showChoiceModal } from "./components/modals.js";
import { createSession, deleteSession, ApiError } from "./api.js";
import { syncFocus } from "./utils/focus.js";
import { remindIdle } from "./utils/reminders.js";

/* The workout in progress is its session on the server, made at Start
   (views/activeWorkout.js) and kept until it's finished or discarded, with
   or without sets. state.js holds what this device knows of it. */

/* When the workout on screen began, for the stopwatch: its session's
   start. Null if unknown (a session from before the app recorded it), or
   if workoutId isn't the one in progress. */
export function getWorkoutStartedAt(workoutId) {
    return state.currentSessionId !== null && state.currentWorkoutId === workoutId ? state.currentStartedAt : null;
}

/* The calendar plan the workout in progress (workoutId) was started from,
   or null. Kept on the session, so this holds after a reload or on
   another device. */
export function workoutPlanId(workoutId) {
    return state.currentSessionId !== null && state.currentWorkoutId === workoutId ? state.currentPlanId : null;
}

/* This session becomes the workout in progress here: one just made at
   Start, or one already in progress (another device's, or a Start whose
   answer came too late) that this device takes up. */
export function adoptSession(session) {
    state.currentSessionId = session.id;
    state.currentSessionDate = session.date;
    state.currentWorkoutId = session.workoutId;
    state.currentLastActivityAt = session.lastActivityAt ? Date.parse(session.lastActivityAt) : Date.now();
    state.currentStartedAt = session.startedAt ? Date.parse(session.startedAt) : null;
    state.currentPlanId = session.scheduledWorkoutId ?? null;
    syncFocus(); // a workout in progress: apps blocked, if that's on
    remindIdle();
}

// A set was logged, edited or deleted (the server records the same).
export function touchActivity() {
    if (state.currentSessionId !== null) state.currentLastActivityAt = Date.now();
    remindIdle();
}

/* Makes the session for workout, as Start does. Resolves
   { session, created }: created false when the one already in progress
   (the server's 409) is this same workout, which is then taken up
   instead, or { other } when it's a different workout, for the caller to
   ask about (askAboutOther). Throws when it can't be made. Changes no
   state: the caller adopts the session once it's sure. */
export async function openSession(workoutId, startedAt, planId) {
    try {
        return { session: await createSession(workoutId, startedAt, planId), created: true };
    } catch (e) {
        if (!(e instanceof ApiError && e.status === 409 && e.inProgress)) throw e;
        if (e.inProgress.workoutId === workoutId) return { session: e.inProgress, created: false };
        return { other: e.inProgress };
    }
}

/* A different workout is already in progress, started on another device
   this one didn't know about (the server allows one per account). Asks:
   go to that one, or discard it and carry on here. "here" says what
   carrying on is ("start here", "log here"). Resolves "go", "discard" or
   null (Cancel). */
export function askAboutOther(other, here) {
    const otherWorkout = findWorkout(other.workoutId);
    const name = otherWorkout ? otherWorkout.name : "Another workout";
    return showChoiceModal(`"${name}" is in progress on another device.`, [
        ...(otherWorkout ? [{ label: `Go to ${name}`, value: "go" }] : []),
        { label: `Discard it & ${here}`, value: "discard" }
    ]);
}

/* A set's save found the session gone (discarded on another device, or
   removed by the server's cleanup of empty workouts): the next set makes
   a new one (ensureCurrentSession) with the same Start time and plan, so
   the stopwatch and the calendar carry over. */
let gone = null;

export function forgetGoneSession() {
    gone = { workoutId: state.currentWorkoutId, startedAt: state.currentStartedAt, planId: state.currentPlanId };
    clearCurrentSession();
}

/* Two set rows can save at nearly the same moment (e.g. on a slow phone
   connection); both must land in one session. Callers arriving while the
   create is in flight share its promise instead of creating another.
   Only needed once the session is gone (forgetGoneSession): Start makes
   it otherwise. */
let pendingSession = null;

export async function ensureCurrentSession(workout) {
    if (state.currentSessionId !== null) return state.currentSessionId;
    if (!pendingSession) {
        const mine = gone && gone.workoutId === workout.id;
        const startedAt = mine ? gone.startedAt : null;
        const planId = mine ? gone.planId : null;
        const create = function() { return openSession(workout.id, startedAt, planId); };
        pendingSession = create()
            .then(async function(opened) {
                if (opened.other) opened = await resolveOtherInProgress(opened.other, create);
                adoptSession(opened.session);
                gone = null;
                return opened.session.id;
            })
            .finally(function() { pendingSession = null; });
    }
    return pendingSession;
}

/* While logging, another workout turned out to be in progress (see
   askAboutOther). Resolves what openSession does for the session to log
   into; throws if the set shouldn't be saved here (Cancel, or gone to the
   other workout). */
async function resolveOtherInProgress(other, create) {
    const choice = await askAboutOther(other, "log here");
    if (choice === "discard") {
        await deleteSession(other.id);
        const opened = await create();
        if (opened.other) throw new Error("Another workout is in progress");
        return opened;
    }
    if (choice === "go") {
        // That one becomes the workout in progress here too; open it.
        gone = null;
        adoptSession(other);
        // (imported here: activeWorkout.js imports this file)
        const { startWorkout } = await import("./views/activeWorkout.js");
        const { setActiveTab } = await import("./components/bottomNav.js");
        startWorkout(other.workoutId, { onComplete: function() { setActiveTab("home"); } });
    }
    throw new Error("Another workout is in progress");
}

/* Unconditional delete of the in-progress session: Discard. Its logged
   sets go too. Throws (and keeps the session) if the delete fails, so a
   workout is never silently left half-discarded; already gone counts. */
export async function abandonSession() {
    if (state.currentSessionId !== null) {
        await deleteSession(state.currentSessionId);
        clearCurrentSession();
    }
}
