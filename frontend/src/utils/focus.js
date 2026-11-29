/* Block apps during workouts, in the iPhone app only: the WorkoutFocus
   plugin in the iOS shell (mobile/ios/App/App/WorkoutFocus.swift), called
   through the native bridge like health.js. With it on, every app but the
   ones ticked in Apple's picker (and Phone) is blocked while a workout is
   in progress: from Start to Finish, Discard or auto-end, or until the
   block's time is up (blockMinutes from the workout's start), whichever
   is first.

   One rule, applied whenever something might have changed it (syncFocus):
   blocked exactly when the switch is on, a workout is in progress and its
   time isn't up. So opening the app with nothing in progress always lifts
   a block left behind (the app killed mid-workout, a workout ended on
   another device). With the app closed, iOS lifts it on time by itself
   (the FocusMonitor extension), and an "Apps unblocked" notification
   says so.

   Unblock now (here, or the app icon's quick action) lifts it until the
   workout ends: the phone then refuses to block again until it's next
   told to unblock, which happens once no workout is in progress.

   The switch and the time are this phone's (localStorage), like the
   choice of apps, which only iOS knows. An older build without the
   plugin, or a browser, never shows the setting. */
import { state } from "../state.js";
import { getStartedWorkoutId, getWorkoutStartedAt } from "../session.js";
import { remind, forget } from "./reminders.js";

const PLUGIN = "WorkoutFocus";
const ON_KEY = "fitness.blockApps";
const MINUTES_KEY = "fitness.blockAppsMinutes";

// How long a block lasts, from the workout's start: the choices, and the
// one until another is picked.
export const BLOCK_MINUTES = [60, 90, 120, 150, 180];
export const DEFAULT_BLOCK_MINUTES = 150;

function native() {
    const cap = window.Capacitor;
    return !!cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()
        && typeof cap.nativePromise === "function";
}

function call(method, options) {
    return window.Capacitor.nativePromise(PLUGIN, method, options || {});
}

/* { available, authorized, allowedCount, blocking, paused }, or null where
   the setting can't be offered (a browser, a build without the plugin,
   iOS 15). */
export async function focusStatus() {
    if (!native()) return null;
    try {
        const status = await call("status");
        return status && status.available ? status : null;
    } catch (e) {
        return null;
    }
}

export function blockAppsOn() {
    try {
        return localStorage.getItem(ON_KEY) === "1";
    } catch (e) {
        return false;
    }
}

export function setBlockAppsOn(on) {
    try {
        if (on) localStorage.setItem(ON_KEY, "1");
        else localStorage.removeItem(ON_KEY);
    } catch (e) { /* stays as it was */ }
    syncFocus();
}

export function blockMinutes() {
    let n = NaN;
    try { n = Number(localStorage.getItem(MINUTES_KEY)); } catch (e) { /* the default */ }
    return BLOCK_MINUTES.includes(n) ? n : DEFAULT_BLOCK_MINUTES;
}

// Applies to the workout in progress too: its block ends at the new time.
export function setBlockMinutes(minutes) {
    if (!BLOCK_MINUTES.includes(minutes)) return;
    try { localStorage.setItem(MINUTES_KEY, String(minutes)); } catch (e) { /* stays as it was */ }
    syncFocus();
}

// "2h 30m", "1h", "45m".
export function formatBlockTime(minutes) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return `${m}m`;
    return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

// Apple's Screen Time permission (Face ID or passcode). Resolves whether
// it was given.
export async function authorizeFocus() {
    try {
        const { authorized } = await call("authorize");
        return !!authorized;
    } catch (e) {
        return false;
    }
}

// The Allowed apps sheet. Resolves { allowedCount, saved }.
export async function pickAllowedApps() {
    return call("pickAllowedApps");
}

// Unblock now: lifted until the workout in progress ends.
export async function pauseFocus() {
    forget("focus-end");
    await call("pause");
}

function workoutInProgressId() {
    if (state.currentSessionId !== null) return state.currentWorkoutId;
    return getStartedWorkoutId();
}

// A workout whose start this phone never learnt (an old session): its
// block counts from when it was first seen here.
let firstSeen = { workoutId: null, at: null };

/* When the block on the workout in progress ends (ms), or null if there's
   no workout in progress. */
export function blockEndsAt() {
    const workoutId = workoutInProgressId();
    if (workoutId === null || workoutId === undefined) return null;
    let startedAt = getWorkoutStartedAt(workoutId);
    if (!startedAt) {
        if (firstSeen.workoutId !== workoutId) firstSeen = { workoutId, at: Date.now() };
        startedAt = firstSeen.at;
    }
    return startedAt + blockMinutes() * 60 * 1000;
}

let applied;      // what the phone was last told ("off", or the end time); undefined at start
let scheduled = false;
let endTimer = null;
// Not until the app has loaded the workout in progress (initFocus): before
// that, "nothing in progress" may only mean not known yet.
let ready = false;

/* Block or lift, to match the rule above. Batched to the end of the
   current task, so a change in steps (the started workout giving way to
   its session) is one call, never a lift and a block. */
export function syncFocus() {
    if (!ready || scheduled || !native()) return;
    scheduled = true;
    setTimeout(apply, 0);
}

function apply() {
    scheduled = false;
    if (endTimer !== null) {
        clearTimeout(endTimer);
        endTimer = null;
    }
    const endsAt = blockAppsOn() ? blockEndsAt() : null;
    const want = endsAt !== null && Date.now() < endsAt;
    const next = want ? String(endsAt) : "off";
    if (want) endTimer = setTimeout(syncFocus, endsAt - Date.now() + 500);   // lift on time while open
    if (next === applied) return;
    applied = next;
    if (!want) {
        forget("focus-end");
        call("unblock").catch(function() { applied = undefined; });
        return;
    }
    call("block", { endsAt }).then(function(result) {
        // Not blocking: paused (Unblock now) for this workout.
        if (!result || !result.blocking) {
            forget("focus-end");
            return;
        }
        remind("focus-end", endsAt, "Apps unblocked",
            `Your ${formatBlockTime(blockMinutes())} block is up. Finish your workout when you're done.`);
    }).catch(function() { applied = undefined; });
}

// At start, and whenever the app comes back on screen (a started workout
// lapses at midnight; a block may have been left from before, or its time
// may be up). Only where the plugin is (not in an older build, or on iOS 15).
export async function initFocus() {
    if (!(await focusStatus())) return;
    ready = true;
    syncFocus();
    document.addEventListener("visibilitychange", function() {
        if (document.visibilityState !== "visible") return;
        applied = undefined;   // ask the phone again, whatever it was told
        syncFocus();
    });
}
