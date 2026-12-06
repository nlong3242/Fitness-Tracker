import { startWorkout } from "../views/activeWorkout.js";
import { liveWorkout } from "./liveWorkout.js";
import { setActiveTab } from "./bottomNav.js";

/* Where going back into the workout in progress lands: on the exercise
   whose set was logged last (where you're up to), not wherever the page was
   left. Nothing logged yet: the first exercise. The one rule for every way
   back in: the Resume buttons (Home, the Workouts tab, a workout's overview,
   the calendar), the rest-over pop-up and tapping the phone's
   notification (returnToWorkout).

   Not a reload or cold start by itself: that reopens the very page that
   was showing (router.js #/live?exercise=); a notification tap that
   started the app then goes on into the workout. */

/* The exercise of the set logged last among `sets` (the session's sets as
   the server has them; ids only grow), or null if none. */
export function lastLoggedExerciseId(sets) {
    let last = null;
    for (const set of sets || []) {
        if (last === null || set.id > last.id) last = set;
    }
    return last ? last.exerciseId : null;
}

/* Opens the workout in progress on that exercise; Back from it goes Home.
   options: as startWorkout's (button, onComplete). Resolves false if no
   workout is in progress, or it didn't open. */
export function resumeLiveWorkout(options) {
    const live = liveWorkout();
    if (!live) return Promise.resolve(false);
    return startWorkout(live.id, { onComplete: function() { setActiveTab("home"); }, ...options });
}

// On the workout in progress's own page right now.
export function inLiveWorkout() {
    return location.hash.startsWith("#/live");
}

/* The Lock Screen card (or its Log set) tapped: the workout in progress
   on that exercise, unless it's showing already. Resolves whether it opened. */
export function openLiveExercise(exerciseId) {
    if (liveWorkout() === null || location.hash === `#/live?exercise=${exerciseId}`) return Promise.resolve(false);
    return resumeLiveWorkout({ exerciseId });
}

/* From outside the workout (the rest-over pop-up, the phone's notification):
   back into it by the rule. Already in it, or none in progress: nothing
   (you stay on the exercise you moved to). Resolves whether it opened. */
export function returnToWorkout() {
    if (inLiveWorkout() || liveWorkout() === null) return Promise.resolve(false);
    return resumeLiveWorkout();
}
