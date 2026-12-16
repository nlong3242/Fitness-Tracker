import { state, findWorkout } from "../state.js";
import { syncLiveCard } from "../utils/liveActivity.js";

/* "A workout is open" signals (they replaced the old Resume bar):
   - a glowing dot on the Home tab, on every page while a workout is open,
   - the home page's big button, which turns into "Resume <workout>"
     (home.js asks liveWorkout()).
   Open means an in-progress session, made at Start (session.js).
   Views swap #app-content freely (often without going through
   setActiveTab), so a MutationObserver on it re-evaluates the dot after
   every navigation instead of each view having to remember to. */

export function initLiveWorkout() {
    const content = document.getElementById("app-content");
    new MutationObserver(updateLiveIndicator).observe(content, { childList: true });
    updateLiveIndicator();
}

// The workout that's open right now, or null.
export function liveWorkout() {
    return state.currentSessionId !== null ? findWorkout(state.currentWorkoutId) || null : null;
}

export function updateLiveIndicator() {
    const live = liveWorkout();
    // The Lock Screen card goes once no workout is in progress.
    syncLiveCard(live);
    const homeTab = document.querySelector('#bottom-nav [data-tab="home"]');
    if (!homeTab) return;
    homeTab.classList.toggle("live", live !== null);
    homeTab.setAttribute("aria-label", live ? `Home, ${live.name} in progress` : "Home");
}
