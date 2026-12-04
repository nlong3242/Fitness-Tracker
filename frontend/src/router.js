import { findWorkout } from "./state.js";
import { fetchExercise } from "./api.js";
import { setActiveTab, highlightTab } from "./components/bottomNav.js";
import { liveWorkout } from "./components/liveWorkout.js";
import { renderBodyWeightPage } from "./views/bodyweight.js";
import { renderStepsPage } from "./views/steps.js";
import { renderSettingsPage } from "./views/settings.js";
import { renderChangePasswordPage, renderDeleteAccountPage, renderPrivacyPage } from "./views/account.js";
import { renderRestTimerPage } from "./views/timers.js";
import { renderBlockAppsPage } from "./views/blockApps.js";
import { renderPermissionsPage } from "./views/permissions.js";
import { renderSetVideosPage } from "./views/setVideos.js";
import { renderProfilePage } from "./views/profile.js";
import { startWorkout } from "./views/activeWorkout.js";
import { viewWorkout } from "./views/workoutDetail.js";
import { viewPastSessions } from "./views/pastSessions.js";
import { viewSessionSummary } from "./views/summary.js";
import { sessionSummaryRoute, calendarSessionRoute } from "./utils/routes.js";
import { backToHome } from "./views/home.js";
import { editPastSession } from "./views/editSession.js";
import { navigateToCalendarDay, navigateToCalendarMonth } from "./views/calendar.js";
import { renderExercisePage } from "./views/exercisePage.js";
import { renderExerciseEditPage } from "./views/exerciseEdit.js";
import { KEYS, readJson, writeJson } from "./utils/storage.js";

/* Hash routes, so a reload (or iOS restarting the Home Screen app) comes
   back to the same page instead of Home. Each page records where it is
   with setRoute() when it renders; restoreRoute() reopens it at startup.
   replaceState, not pushState: the address follows the page but no history
   entries pile up, and the in-app Back buttons keep working as before.

     #/home                                  #/bodyweight
     #/steps                                 #/steps/trends
     #/settings                              #/settings/password
     #/settings/profile                      #/settings/rest
     #/settings/delete-account               #/settings/focus  (Block apps)
     #/settings/permissions                  #/settings/privacy
     #/settings/videos  (Set videos)
     #/workouts                              #/workouts/12
       #/workouts/12?back=home (or back=calendar/2026-10-25, calendar/2026-10): opened from there
     #/workouts/12/sessions                  #/workouts/12/sessions/345?date=2026-10-24
     #/workouts/12/sessions/345/edit?date=2026-10-24&exercise=7  (editing a finished workout)
       either session route + &back=exercises/7/history: opened from that History tab (&back=home: from Home)
       a session route + &done=1: the summary right after Finish (Back goes Home)
     #/workouts/12/exercises/7               #/workouts/12/exercises/7/history (/edit)
     #/calendar/2026-10                      #/calendar/2026-10-25
     #/calendar/2026-10-25/sessions/345?workout=12
     #/exercises            #/exercises/7    #/exercises/7/history (/edit)
     #/live?exercise=55

   Pages holding unsaved state in memory (create workout, exercise picker,
   the live workout's review step) don't record a route, so a reload lands
   on the page they were opened from. After a reload, Back goes to the
   page's parent route; a deleted workout, session or exercise falls back
   to the nearest page that still exists. */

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

function savedRoute() {
    const saved = readJson(LAST_ROUTE_KEY);
    if (!saved || typeof saved.route !== "string") return "";
    if (saved.route.startsWith("#/live")) return saved.route;
    return Date.now() - saved.at < RESTORE_WITHIN_MS ? saved.route : "";
}

export async function restoreRoute() {
    if (!location.hash) {
        const saved = savedRoute();
        if (saved) history.replaceState(null, "", saved);
    }
    const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
    const parts = path.split("/").filter(Boolean);
    const params = new URLSearchParams(query || "");
    try {
        if (await openRoute(parts, params)) return;
    } catch (e) { /* fall through to Home */ }
    setActiveTab("home");
}

const MONTH = /^\d{4}-\d{2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const BACK_TO_HISTORY = /^(home|(exercises|workouts\/\d+\/exercises)\/\d+\/history)$/;

function id(s) {
    return /^\d+$/.test(s || "") ? Number(s) : null;
}

// Returns true once a page is showing; false sends the caller to Home.
async function openRoute(parts, params) {
    switch (parts[0]) {
        case "bodyweight":
            highlightTab("home");
            await renderBodyWeightPage();
            return true;
        case "steps":
            highlightTab("home");
            await renderStepsPage({ tab: parts[1] === "trends" ? "trends" : "overview" });
            return true;
        case "settings":
            highlightTab("home");
            if (parts[1] === "password") renderChangePasswordPage();
            else if (parts[1] === "delete-account") renderDeleteAccountPage();
            else if (parts[1] === "rest") renderRestTimerPage();
            else if (parts[1] === "focus") await renderBlockAppsPage();
            else if (parts[1] === "permissions") await renderPermissionsPage();
            else if (parts[1] === "videos") await renderSetVideosPage();
            else if (parts[1] === "privacy") await renderPrivacyPage();
            else if (parts[1] === "profile") await renderProfilePage();
            else await renderSettingsPage();
            return true;
        case "live":
            return openLive(params);
        case "workouts":
            return openWorkouts(parts, params);
        case "calendar":
            return openCalendar(parts, params);
        case "exercises":
            return openExercises(parts);
        default:
            return false;
    }
}

async function openLive(params) {
    const live = liveWorkout();
    if (!live) return false;
    return startWorkout(live.id, {
        exerciseId: id(params.get("exercise")),
        onComplete: function() { setActiveTab("home"); }
    });
}

async function openWorkouts(parts, params) {
    const workoutId = id(parts[1]);
    if (workoutId === null || !findWorkout(workoutId)) {
        await setActiveTab("workouts");
        return true;
    }
    // Opened from an exercise's History tab or Home: "back" is that page's route.
    const back = BACK_TO_HISTORY.test(params.get("back") || "") ? params.get("back") : null;
    highlightTab(back === "home" ? "home" : back && back.startsWith("exercises") ? "exercises" : "workouts");
    if (parts[2] === "sessions") {
        const sessionId = id(parts[3]);
        const date = params.get("date");
        if (sessionId !== null && DAY.test(date || "")) {
            // Just finished: Back goes Home (on today, as after a workout).
            const done = params.get("done") === "1" && parts[4] !== "edit";
            const toHistory = done ? function() { return setActiveTab("home"); } : back && function() {
                history.replaceState(null, "", `#/${back}`);
                // Home: back to the day it showed, not today.
                return back === "home" ? backToHome() : restoreRoute();
            };
            const summary = function() {
                return viewSessionSummary(workoutId, sessionId, date, toHistory || function() { viewPastSessions(workoutId); },
                    done ? `${sessionSummaryRoute(workoutId, sessionId, date)}&done=1`
                        : back ? `${sessionSummaryRoute(workoutId, sessionId, date)}&back=${back}` : undefined);
            };
            // Editing a finished workout: after a reload, Back goes to its
            // summary (or the History tab it was opened from), Next to its summary.
            if (parts[4] === "edit" && await editPastSession(workoutId, sessionId, date, {
                exerciseId: id(params.get("exercise")), onBack: toHistory || summary, onDone: summary, onGone: toHistory,
                backRoute: back
            })) return true;
            try {
                await summary();
                return true;
            } catch (e) { /* session deleted: show the list instead */ }
        }
        await viewPastSessions(workoutId);
        return true;
    }
    if (parts[2] === "exercises" && id(parts[3]) !== null) {
        try {
            const exercise = await fetchExercise(id(parts[3]));
            const workout = findWorkout(workoutId);
            openExercise(exercise, parts[4], {
                routeFor: eid => `#/workouts/${workoutId}/exercises/${eid}`,
                onBack: function() { viewWorkout(workoutId); },
                onDone: function() { viewWorkout(workoutId); },
                workout: { id: workout.id, name: workout.name }
            });
            return true;
        } catch (e) { /* exercise gone: show the workout instead */ }
    }
    // ?back=: opened from Home or the calendar (workoutDetail.js checks it).
    await viewWorkout(workoutId, { from: params.get("back") });
    return true;
}

async function openCalendar(parts, params) {
    const when = parts[1] || "";
    if (MONTH.test(when)) {
        const [y, m] = when.split("-").map(Number);
        await navigateToCalendarMonth(y, m - 1);
        return true;
    }
    if (!DAY.test(when)) {
        await setActiveTab("calendar");
        return true;
    }
    const sessionId = id(parts[3]);
    const workoutId = id(params.get("workout"));
    if (parts[2] === "sessions" && sessionId !== null && workoutId !== null && findWorkout(workoutId)) {
        highlightTab("calendar");
        try {
            await viewSessionSummary(workoutId, sessionId, when,
                function() { navigateToCalendarDay(when); },
                calendarSessionRoute(when, sessionId, workoutId));
            return true;
        } catch (e) { /* session deleted: show the day instead */ }
    }
    await navigateToCalendarDay(when);
    return true;
}

// An exercise's page: "history" opens its History tab, "edit" the edit
// page (only for the user's own; a built-in one shows its page instead).
function openExercise(exercise, sub, opts) {
    if (sub === "edit" && !exercise.builtIn) renderExerciseEditPage(exercise, opts);
    else renderExercisePage(exercise, { ...opts, tab: sub });
}

async function openExercises(parts) {
    const exerciseId = id(parts[1]);
    if (exerciseId !== null) {
        highlightTab("exercises");
        try {
            const exercise = await fetchExercise(exerciseId);
            openExercise(exercise, parts[2], {
                routeFor: eid => `#/exercises/${eid}`,
                onBack: function() { setActiveTab("exercises"); }
            });
            return true;
        } catch (e) { /* exercise gone: show the library instead */ }
    }
    await setActiveTab("exercises");
    return true;
}
