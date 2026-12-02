import { startWorkout } from "../views/activeWorkout.js";
import { liveWorkout } from "./liveWorkout.js";
import { setActiveTab } from "./bottomNav.js";

/* Where going back into the workout in progress lands: on the exercise
   whose set was logged last (where you're up to), not wherever the page was
   left. Nothing logged yet: the first exercise. The one rule for every way
   back in: the Resume buttons (Home, the Workouts tab, a workout's overview,
   the calendar), and to come, the rest-over pop-up and tapping the phone's
   notification (resumeLiveWorkout).

   Not a reload or cold start: that reopens the very page that was showing
   (router.js #/live?exercise=). */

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
