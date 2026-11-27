import { state, findWorkout, clearCurrentSession } from "./state.js";
import { finishSession } from "./api.js";
import { clearStartedWorkout } from "./session.js";
import { clearDrafts, loadLiveExercises } from "./drafts.js";
import { syncCalendarOnFinish } from "./views/activeWorkout.js";
import { setActiveTab } from "./components/bottomNav.js";
import { updateLiveIndicator } from "./components/liveWorkout.js";
import { showConfirmModal } from "./components/modals.js";
import { renderHomePage, warmHome } from "./views/home.js";

/* Idle auto-end: a workout with no set logged, edited or deleted for
   IDLE_LIMIT is finished exactly as the Finish button would (same calendar
   entry, on the session's own date). A web page can't run while closed, so
   this runs when the app opens, every minute while it's open, and whenever
   it comes back to the foreground; the user is told when it happens. */

const IDLE_LIMIT_MS = 5 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 1000;

let ending = false;

export async function endIdleWorkout() {
    if (ending || state.currentSessionId === null || state.currentLastActivityAt === null) return;
    if (Date.now() - state.currentLastActivityAt < IDLE_LIMIT_MS) return;

    ending = true;
    const sessionId = state.currentSessionId;
    const sessionDate = state.currentSessionDate;
    const workoutId = state.currentWorkoutId;
    try {
        // null order: the server uses the workout's own exercise order,
        // unless exercises were added, replaced or removed today: then
        // exactly today's list, for today only (nobody's there to ask). It
        // ended at the last set, not now: the idle hours aren't workout time.
        const live = loadLiveExercises(workoutId);
        const exact = live ? { exerciseIds: live.ids, updateWorkout: false } : null;
        await finishSession(sessionId, null, state.currentLastActivityAt, exact);
    } catch (e) {
        ending = false; // offline etc.: still in progress, try again next check
        return;
    }
    await syncCalendarOnFinish(workoutId, sessionId, sessionDate, null);
    clearCurrentSession();
    clearStartedWorkout();
    clearDrafts();

    // Don't leave the user on a live workout that no longer exists.
    if (document.getElementById("exercise-cards") !== null) await setActiveTab("home");
    else if (document.getElementById("home-days") !== null) renderHomePage(); // stats changed
    else {
        updateLiveIndicator();
        warmHome(); // ready for whenever Home is opened
    }

    const workout = findWorkout(workoutId);
    const name = workout ? workout.name : "Your workout";
    await showConfirmModal(
        `${name} was ended automatically — nothing was logged for 5 hours. Your sets are saved.`,
        "OK"
    );
    ending = false;
}

export function startIdleWatch() {
    endIdleWorkout();
    setInterval(endIdleWorkout, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", function() {
        if (!document.hidden) endIdleWorkout();
    });
}
