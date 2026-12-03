/* Notifications the iPhone shows by itself at a set time, in the iPhone
   app only: the Reminders plugin in the iOS shell
   (mobile/ios/App/App/Reminders.swift), called through the native bridge
   like health.js. They're local (no server): rest over, apps unblocked,
   a workout about to end itself. iOS only shows them while the app isn't
   on screen; on screen the app shows the same thing itself.

   Each has an id; scheduling it again replaces it, and forget() stops one
   that hasn't come yet. Apple's permission is asked at first launch or in
   Settings › Permissions (views/permissions.js); refused, nothing shows
   and nothing else changes. An older build without the plugin, or a
   browser: nothing happens. */
import { state } from "../state.js";
import { isNative, nativeCall } from "./native.js";

const PLUGIN = "Reminders";

// A workout with nothing logged, edited or deleted for this long is ended
// by itself (autoEnd.js); IDLE_WARN_MS before that, a reminder says so.
export const IDLE_END_MS = 5 * 60 * 60 * 1000;
const IDLE_WARN_MS = 15 * 60 * 1000;

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

/* A length in words for the idle notices, so they follow the numbers
   above: "4h 45m" short; "5 hours" or "15 minutes" long. */
export function idleWords(ms, short = false) {
    const h = Math.floor(ms / HOUR_MS), m = Math.round((ms % HOUR_MS) / MINUTE_MS);
    if (short) return [h && h + "h", m && m + "m"].filter(Boolean).join(" ");
    if (h && !m) return h + (h === 1 ? " hour" : " hours");
    const total = Math.round(ms / MINUTE_MS);
    return total + (total === 1 ? " minute" : " minutes");
}

function call(method, options) {
    return nativeCall(PLUGIN, method, options);
}

/* "granted", "denied" or "prompt" (not asked yet); null where there are
   no notifications (a browser, a build without the plugin). */
export async function remindersStatus() {
    if (!isNative()) return null;
    try {
        const { status } = await call("status");
        return status || null;
    } catch (e) {
        return null;
    }
}

// Apple's question (only ever shown once). Resolves whether it's allowed.
export async function askForReminders() {
    if (!isNative()) return false;
    try {
        const { granted } = await call("request");
        return !!granted;
    } catch (e) {
        return false;
    }
}

// The app's page in iPhone Settings: where a refused permission is turned
// on, since iOS asks only once.
export function openAppSettings() {
    if (!isNative()) return;
    call("openSettings").catch(function() { /* a build without it */ });
}

// at: ms since 1970.
export function remind(id, at, title, body) {
    if (!isNative()) return;
    call("schedule", { id, at, title, body }).catch(function() { /* a build without it */ });
}

/* fn(id) when one of these notifications is tapped (the app opening from
   it, cold start included: the plugin keeps the tap until this listens).
   Nothing in a browser or a build without it. */
export function onReminderTapped(fn) {
    if (!isNative() || typeof window.Capacitor.addListener !== "function") return;
    try {
        window.Capacitor.addListener(PLUGIN, "tapped", function(data) { fn(data && data.id); });
    } catch (e) { /* a build without it */ }
}

export function forget(...ids) {
    if (!isNative()) return;
    call("cancel", { ids }).catch(function() { /* a build without it */ });
}

/* "Still training?" before the workout in progress ends itself for being
   idle, from its last activity; again after each set. None without a
   session (a started workout has nothing to end). */
export function remindIdle() {
    if (state.currentSessionId === null || state.currentLastActivityAt === null) {
        forget("idle");
        return;
    }
    remind("idle", state.currentLastActivityAt + IDLE_END_MS - IDLE_WARN_MS, "Still training?",
        `Nothing's been logged for ${idleWords(IDLE_END_MS - IDLE_WARN_MS, true)}. Your workout ends itself in ${idleWords(IDLE_WARN_MS)}; log a set to keep it going.`);
}
