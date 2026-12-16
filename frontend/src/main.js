import { state, findWorkout } from "./state.js";
import { fetchWorkouts, fetchUnfinishedSession, fetchMe, fetchProfile, setUnauthorizedHandler, setSetsDeletedHandler, ApiError } from "./api.js";
import { tidySetVideos, tidySetVideosDaily, onSetVideoChange } from "./utils/setVideo.js";
import { startSetVideoBackup, backUpSetVideos } from "./utils/setVideoBackup.js";
import { showNoticeModal } from "./components/modals.js";
import { getToken, rememberLoggedInHere } from "./auth.js";
import { renderBottomNav } from "./components/bottomNav.js";
import { renderLoginPage } from "./views/login.js";
import { showSetupSteps } from "./views/setup.js";
import { showPermissionsIntro } from "./views/permissions.js";
import { restoreRoute } from "./router.js";
import { tidyLeftSessions } from "./views/editSession.js";
import { initLiveWorkout } from "./components/liveWorkout.js";
import { initRestTimer } from "./components/restTimer.js";
import { returnToWorkout, openLiveExercise, inLiveWorkout } from "./components/resumeWorkout.js";
import { onLiveCardOpened, onLiveCardBrowsed } from "./utils/liveActivity.js";
import { startIdleWatch } from "./autoEnd.js";
import { keepCaretAtEnd } from "./utils/caretAtEnd.js";
import { initPageTransitions } from "./utils/pageTransition.js";
import { initSwipeBack } from "./utils/swipeBack.js";
import { initPageCopies } from "./utils/pageCopies.js";
import { initFocus } from "./utils/focus.js";
import { remindIdle, onReminderTapped } from "./utils/reminders.js";
import { KEYS, forget } from "./utils/storage.js";

// Pick up a workout left in progress (page reloaded, iOS closed the app...)
// so the home page can offer to resume it. Best-effort: skipped if this fails.
async function restoreInProgressSession() {
    // A workout started with nothing logged, from before Start made the
    // session: on this device only, with no sets, so nothing is lost.
    forget(KEYS.startedWorkout);
    try {
        const session = await fetchUnfinishedSession();
        if (session && findWorkout(session.workoutId)) {
            state.currentSessionId = session.id;
            state.currentSessionDate = session.date;
            state.currentWorkoutId = session.workoutId;
            state.currentLastActivityAt = session.lastActivityAt ? Date.parse(session.lastActivityAt) : null;
            state.currentStartedAt = session.startedAt ? Date.parse(session.startedAt) : null;
            state.currentPlanId = session.scheduledWorkoutId ?? null;
        }
    } catch (e) { /* keep going without it */ }
}

// Mirror the visual viewport into CSS so modal overlays (modals.css) fit
// the area above the iOS keyboard instead of the full screen behind it.
function trackVisualViewport() {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement.style;
    const sync = () => {
        root.setProperty("--vv-height", `${vv.height}px`);
        root.setProperty("--vv-top", `${vv.offsetTop}px`);
    };
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    sync();
}

/* A login ended elsewhere (Log out everywhere, a password change on another
   device) only shows up on this device's next request. So ask the server
   when the app comes back on screen: a refused login brings up the login
   page at once (setUnauthorizedHandler), before the user taps anything.
   At most every 30 s; offline, nothing happens. */
const LOGIN_CHECK_EVERY_MS = 30 * 1000;
let lastLoginCheck = Date.now();

function checkLoginWhenShown() {
    document.addEventListener("visibilitychange", function() {
        if (document.visibilityState !== "visible" || !getToken()) return;
        if (document.getElementById("auth-screen")) return;
        // Back to the app on a new day: the set videos' tidy-up too; and
        // their backup, whatever is waiting (utils/setVideoBackup.js).
        tidySetVideosDaily();
        backUpSetVideos();
        if (Date.now() - lastLoginCheck < LOGIN_CHECK_EVERY_MS) return;
        lastLoginCheck = Date.now();
        fetchMe().catch(function() { /* 401 handled in api.js; offline: try next time */ });
    });
}

async function bootstrap() {
    trackVisualViewport();
    keepCaretAtEnd();
    initPageTransitions();
    initPageCopies();
    initSwipeBack();
    // iOS only shows a button or row as pressed (:active) while a finger is
    // on it if the page listens for touches; without this a tap gives no
    // feedback until the next page appears.
    document.addEventListener("touchstart", function() {}, { passive: true });
    // No login, or the server turned the token down: the login page, which
    // reloads the app once someone logs in.
    setUnauthorizedHandler(renderLoginPage);
    if (!getToken()) {
        renderLoginPage();
        return;
    }
    // Logged in from before the Welcome page existed: a later Log out
    // should still open on Log in.
    rememberLoggedInHere();
    try {
        state.workouts = await fetchWorkouts();
    } catch (e) {
        if (e instanceof ApiError && e.status === 401) return;   // login page is up
        throw e;
    }
    // No profile yet (new account, or one from before profiles): the set-up
    // page goes over the app until it's saved. If this can't be checked
    // (offline), ask next start.
    let needsProfile = false;
    try {
        state.profile = await fetchProfile();
        needsProfile = state.profile === null;
    } catch (e) { /* keep going without it */ }
    // No profile yet (just signed up, or closed part-way through): the
    // sign-up steps from step 3 go over the app until it's saved.
    if (needsProfile) showSetupSteps();
    await restoreInProgressSession();
    // Apps blocked if a workout is in progress (and that's on), else not.
    initFocus();
    remindIdle(); // the workout in progress may end itself while closed
    renderBottomNav();
    initLiveWorkout();
    initRestTimer();
    await restoreRoute();
    // Tapping "Rest's over" or "Still training?" goes back into the workout,
    // as the rest pop-up does (a tap that opened the app arrives now, after
    // the page it was on came back). "Apps unblocked" only opens the app.
    onReminderTapped(function(id) {
        if (id === "rest" || id === "idle") returnToWorkout();
    });
    // The workout's Lock Screen card, or its Log set: on that exercise.
    onLiveCardOpened(openLiveExercise);
    // Its « / » used while away: the live page, if showing, follows it.
    onLiveCardBrowsed(function(id) { if (inLiveWorkout()) openLiveExercise(id); });
    // The iPhone app's first start: its permissions, all at once. A new
    // account gets them after the sign-up steps (views/setup.js).
    if (!needsProfile) showPermissionsIntro();
    // A past workout emptied on its editing page while the app closed there.
    tidyLeftSessions();
    // Set videos: tidied after any bulk delete of sets, and once a day
    // (utils/setVideo.js; iPhone app only).
    setSetsDeletedHandler(tidySetVideos);
    tidySetVideosDaily();
    // Their backup: uploads finished while closed, and what's waiting.
    startSetVideoBackup();
    // One being made in the background that couldn't be finished (also one
    // left from the app closing): said once.
    onSetVideoChange(function(change) {
        if (change.saved || !change.mine) return;
        showNoticeModal(change.hasVideo
            ? "A set's new video couldn't be finished, so the set keeps its earlier one."
            : "A set's video couldn't be finished. Record or choose it again from the set's ⋮.");
    });
    startIdleWatch();
    checkLoginWhenShown();
}

bootstrap();
