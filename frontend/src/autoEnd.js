import { state, findWorkout, clearCurrentSession } from "./state.js";
import { finishSession, discardSessionIfEmpty, ApiError } from "./api.js";
import { clearDrafts, loadLiveExercises } from "./drafts.js";
import { setActiveTab } from "./components/bottomNav.js";
import { updateLiveIndicator } from "./components/liveWorkout.js";
import { showNoticeModal } from "./components/modals.js";
import { renderHomePage } from "./views/home.js";
import { warmHome } from "./views/home/warm.js";
import { IDLE_END_MS, idleWords } from "./utils/reminders.js";

/* Idle auto-end: a workout with no set logged, edited or deleted for
   IDLE_END_MS (utils/reminders.js, which warns before it) is finished
   exactly as the Finish button would (same calendar entry, on the
   session's own date); one with nothing logged is removed instead, as
   Finish would. A web page can't run while closed, so
   this runs when the app opens, every minute while it's open, and whenever
   it comes back to the foreground; the user is told when it happens. */

const CHECK_EVERY_MS = 60 * 1000;

let ending = false;

async function endIdleWorkout() {
    if (ending || state.currentSessionId === null || state.currentLastActivityAt === null) return;
    if (Date.now() - state.currentLastActivityAt < IDLE_END_MS) return;

    ending = true;
    const sessionId = state.currentSessionId;
    const workoutId = state.currentWorkoutId;
    /* "removed": nothing was logged, so it went without reaching history.
       "gone": already gone (the server's cleanup of empty workouts, or
       discarded or finished on another device), so there's nothing to say.
       "finished": it had sets, and was finished. */
    let outcome;
    try {
        outcome = await discardSessionIfEmpty(sessionId);
        if (outcome === "kept") {
            // null order: the server uses the workout's own exercise order,
            // unless exercises were added, replaced or removed today: then
            // exactly today's list, for today only (nobody's there to ask). It
            // ended at the last set, not now: the idle hours aren't workout time.
            const live = loadLiveExercises(workoutId);
            const exact = live ? { exerciseIds: live.ids, updateWorkout: false } : null;
            // The calendar is ticked off in the same request.
            await finishSession(sessionId, null, state.currentLastActivityAt, exact);
            outcome = "finished";
        }
    } catch (e) {
        // 409: finished already, on another device.
        if (e instanceof ApiError && (e.status === 404 || e.status === 409)) {
            outcome = "gone";
        } else {
            ending = false; // offline etc.: still in progress, try again next check
            return;
        }
    }
    // Moved on meanwhile (discarded, finished or another started here):
    // that's not this one's to clear.
    if (state.currentSessionId !== sessionId) {
        ending = false;
        return;
    }
    clearCurrentSession();
    clearDrafts();

    // Don't leave the user on a live workout that no longer exists.
    if (document.getElementById("exercise-cards") !== null) await setActiveTab("home");
    else if (document.getElementById("home-days") !== null) renderHomePage(); // stats changed
    else {
        updateLiveIndicator();
        warmHome(); // ready for whenever Home is opened
    }

    if (outcome !== "gone") {
        const workout = findWorkout(workoutId);
        const name = workout ? workout.name : "Your workout";
        await showNoticeModal(outcome === "removed"
            ? `${name} was closed: nothing was logged for ${idleWords(IDLE_END_MS)}.`
            : `${name} was ended automatically — nothing was logged for ${idleWords(IDLE_END_MS)}. Your sets are saved.`);
    }
    ending = false;
}

export function startIdleWatch() {
    endIdleWorkout();
    setInterval(endIdleWorkout, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", function() {
        if (!document.hidden) endIdleWorkout();
    });
}
