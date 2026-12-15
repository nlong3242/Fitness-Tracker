import { KEYS, readJson, writeJson } from "./storage.js";

/* Recording where the app is (router.js's hash routes; each page calls
   setRoute when it renders), here rather than in router.js so the pages
   don't import the router, which imports them. */

export function setRoute(path) {
    if (location.hash !== path) history.replaceState(null, "", path);
    rememberRoute();
}

/* A reload keeps the hash, but iOS starts a closed Home Screen app at the
   address it was added with (no hash). So the last route is also kept on
   the device and used when the app starts without one: always for an open
   workout (the router checks it's still open), otherwise only if the app
   was left within the last hour; after longer, Home is the better start. */
const LAST_ROUTE_KEY = KEYS.lastRoute;
const RESTORE_WITHIN_MS = 60 * 60 * 1000;

function rememberRoute() {
    // Not kept (private mode etc.): reloads still work via the hash.
    writeJson(LAST_ROUTE_KEY, { route: location.hash, at: Date.now() });
}

// Refresh the timestamp when the app goes to the background.
document.addEventListener("visibilitychange", function() {
    if (document.visibilityState === "hidden" && location.hash) rememberRoute();
});

export function savedRoute() {
    const saved = readJson(LAST_ROUTE_KEY);
    if (!saved || typeof saved.route !== "string") return "";
    if (saved.route.startsWith("#/live")) return saved.route;
    return Date.now() - saved.at < RESTORE_WITHIN_MS ? saved.route : "";
}

/* The hash routes of a finished workout's pages, built in one place
   (router.js reads them back; see its route list). */

// Its summary, from the workout (Past workouts, Home, an exercise's history).
export function sessionSummaryRoute(workoutId, sessionId, sessionDate) {
    return `#/workouts/${workoutId}/sessions/${sessionId}?date=${sessionDate}`;
}

// Its summary, opened from a calendar day.
export function calendarSessionRoute(dayIso, sessionId, workoutId) {
    return `#/calendar/${dayIso}/sessions/${sessionId}?workout=${workoutId}`;
}

// Its editing page, on one exercise; backRoute: where the summary's Back goes.
export function editSessionRoute(workoutId, sessionId, sessionDate, exerciseId, backRoute) {
    return `#/workouts/${workoutId}/sessions/${sessionId}/edit?date=${sessionDate}&exercise=${exerciseId}`
        + (backRoute ? `&back=${backRoute}` : "");
}
