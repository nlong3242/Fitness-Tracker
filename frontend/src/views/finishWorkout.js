import { state, clearCurrentSession } from "../state.js";
import { finishSession, setWorkoutExerciseList, discardSessionIfEmpty } from "../api.js";
import { showChoiceModal, showNoticeModal } from "../components/modals.js";
import { settleSaves } from "../components/setInputRow.js";
import { setNavVisible } from "../components/bottomNav.js";
import { clearDrafts, loadLiveExercises } from "../drafts.js";
import { renderWorkoutSummary, viewSessionSummary } from "./summary.js";
import { setRoute, sessionSummaryRoute } from "../utils/routes.js";
import { warmHome } from "./home/warm.js";
import { stopRest } from "../components/restTimer.js";
import { clearSetTimer } from "../components/setTimer.js";
import { endLiveCard } from "../utils/liveActivity.js";

/* Finishing the live workout (Finish on its review): waits for the sets
   still saving, asks about today's exercise changes, then finishes the
   session in one request and shows its summary. */

/* Exercises added, replaced or removed today: ask whether that was for
   today only or the workout from now on. "none" when nothing changed,
   null for Cancel, otherwise "today" or "update". */
async function askAboutChanges(workout, ids) {
    if (!changedFromWorkout(workout, ids)) return "none";
    return showChoiceModal(
        `You changed the exercises in ${workout.name} today. Keep the changes for today only, or update ${workout.name} from now on?`,
        [
            { label: "Today only", value: "today" },
            { label: `Update ${workout.name}`, value: "update" }
        ]);
}

/* workout: the live workout (its exercises as done today); cards: the
   page's #exercise-cards; scheduledWorkoutId: the plan it was started
   from, or null; onComplete: where the workout flow ends. */
export async function finishWorkout(workout, cards, scheduledWorkoutId, onComplete) {
    /* Sets show logged before the server has them (setInputRow.js):
       wait for any still on their way, and don't finish without one
       that failed. */
    await settleSaves();
    if (cards.querySelector(".set-input-row.save-failed")) {
        await showNoticeModal("A set didn't save. Tap ↻ on it to try again, then finish.");
        return;
    }
    const ids = workout.exercises.map(e => e.id);
    // Either answer finishes; Cancel stays on the review.
    const choice = await askAboutChanges(workout, ids);
    if (choice === null) return;
    const sessionId = state.currentSessionId;
    if (!workout.exercises.some(ex => ex.sets && ex.sets.length > 0)) {
        // Nothing logged here, so nothing to save to history, but the
        // changes can still go into the workout.
        if (choice === "update") {
            try {
                await setWorkoutExerciseList(workout.id, ids);
            } catch (e) {
                await showNoticeModal(`Couldn't update ${workout.name}. Check your connection and try again.`);
                return;
            }
        }
        // The session goes, unless another device logged sets in it: then
        // it's finished like any other.
        let removed;
        try {
            // (None: it was found gone, and nothing's been logged since.)
            removed = sessionId === null || await discardSessionIfEmpty(sessionId) !== "kept";
        } catch (e) {
            await showNoticeModal("Couldn't finish the workout. Check your connection and try again.");
            return;
        }
        if (removed) {
            clearCurrentSession();
            endLocalWorkout();
            onComplete();
            return;
        }
    }
    const sessionDate = state.currentSessionDate;
    let exact = null;
    if (choice !== "none") {
        exact = { exerciseIds: ids, updateWorkout: choice === "update" };
    } else if (loadLiveExercises(workout.id)) {
        // Changed and changed back (e.g. dragged away and back again):
        // the workout's own list, so nothing to ask.
        exact = { exerciseIds: ids, updateWorkout: false };
    }
    try {
        // One request: the session and the calendar (the plan it was
        // started from, the day's plan, or a new Done entry).
        await finishSession(sessionId, ids, undefined, exact, scheduledWorkoutId);
    } catch (e) {
        // Keep the session in progress (resumable) and stay on the preview.
        await showNoticeModal("Couldn't finish the workout. Check your connection and try again.");
        return;
    }
    clearCurrentSession();
    endLocalWorkout();
    // After the last change Finish makes: Home is ready by Back.
    warmHome();
    // done=1: a reload comes back to this same just-finished summary.
    const route = `${sessionSummaryRoute(workout.id, sessionId, sessionDate)}&done=1`;
    setRoute(route);
    await renderWorkoutSummary(workout, sessionId, sessionDate, {
        onBack: onComplete,
        reopen: function() { return viewSessionSummary(workout.id, sessionId, sessionDate, onComplete, route); }
    });
}

// Today's exercises or their order aren't the workout's own.
function changedFromWorkout(workout, ids) {
    const live = loadLiveExercises(workout.id);
    return live !== null && ids.join(",") !== live.workoutIds.join(",");
}

// What the phone keeps for a workout in progress, once it ends (finished,
// discarded, or finished with nothing logged): the typed sets and the list,
// the rest and set timers; the tab bar comes back. The session itself is
// the caller's to clear.
export function endLocalWorkout() {
    clearDrafts();
    stopRest();
    clearSetTimer();
    endLiveCard();
    setNavVisible(true);
}
