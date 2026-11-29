/* Block apps during workouts, in the iPhone app only: the WorkoutFocus
   plugin in the iOS shell (mobile/ios/App/App/WorkoutFocus.swift), called
   through the native bridge like health.js. With it on, every app but the
   ones ticked in Apple's picker (and Phone) is blocked while a workout is
   in progress: from Start to Finish, Discard or auto-end.

   One rule, applied whenever something might have changed it (syncFocus):
   blocked exactly when the switch is on and a workout is in progress. So
   opening the app with nothing in progress always lifts a block left
   behind (the app killed mid-workout, a workout ended on another device).

   The switch is this phone's (localStorage), like the choice of apps,
   which only iOS knows. An older build without the plugin, or a browser,
   never shows the setting. */
import { state } from "../state.js";
import { getStartedWorkoutId } from "../session.js";

const PLUGIN = "WorkoutFocus";
const ON_KEY = "fitness.blockApps";

function native() {
    const cap = window.Capacitor;
    return !!cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()
        && typeof cap.nativePromise === "function";
}

function call(method, options) {
    return window.Capacitor.nativePromise(PLUGIN, method, options || {});
}

/* { available, authorized, allowedCount, blocking }, or null where the
   setting can't be offered (a browser, a build without the plugin, iOS 15). */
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

// Apple's app picker. Resolves { allowedCount, saved } (saved false: Cancel).
export async function pickAllowedApps() {
    return call("pickAllowedApps");
}

function workoutInProgress() {
    return state.currentSessionId !== null || getStartedWorkoutId() !== null;
}

let applied;      // true / false once told to the phone; undefined at start
let scheduled = false;
// Not until the app has loaded the workout in progress (initFocus): before
// that, "nothing in progress" may only mean not known yet.
let ready = false;

/* Block or lift, to match the rule above. Batched to the end of the
   current task, so a change in steps (the started workout giving way to
   its session) is one call, never a lift and a block. */
export function syncFocus() {
    if (!ready || scheduled || !native()) return;
    scheduled = true;
    setTimeout(function() {
        scheduled = false;
        const want = blockAppsOn() && workoutInProgress();
        if (want === applied) return;
        applied = want;
        call(want ? "block" : "unblock").catch(function() {
            applied = undefined;   // try again next time
        });
    }, 0);
}

// At start, and whenever the app comes back on screen (a started workout
// lapses at midnight; a block may have been left from before). Only where
// the plugin is (not in an older build, or on iOS 15).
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
