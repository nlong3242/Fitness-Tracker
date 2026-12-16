/* What the app keeps on the phone (localStorage, and sessionStorage for
   what only lasts the visit), read and written through here so a refusal
   (private mode, storage full or turned off) never stops anything: a read
   gives the fallback, a write is just not kept.

   KEYS lists every key, with what it holds. The names never change: an
   installed app's storage carries them (and the Home Screen app keeps its
   storage across updates). Log out (auth.js clearAccountStorage) removes
   every fitness.* and restTimer* key and setTimer, keeping only
   loggedInBefore, apiBase and the phone's own settings marked below. */

export const KEYS = {
    // auth.js
    authToken: "fitness.authToken",                // the login token
    loggedInBefore: "fitness.loggedInBefore",      // "1": a logged-out app opens on Log in
    // config.js (a debug build's server override; read there at load)
    apiBase: "fitness.apiBase",
    // api.js: answers kept for a quick start
    profilePhoto: "fitness.profilePhoto",          // { etag, url }
    exerciseLibrary: "fitness.exerciseLibrary",    // { etag, list }
    // The workout in progress
    startedWorkout: "fitness.startedWorkout",      // left by builds before the workout was made at Start: removed at boot (main.js)
    setDrafts: "fitness.setDrafts",                // drafts.js: typed sets not saved yet
    liveExercises: "fitness.liveExercises",        // drafts.js: today's exercise list
    tidyAfterEdit: "fitness.tidyAfterEdit",        // editSession.js: session ids to tidy
    restEndsAt: "restTimerEndsAt",                 // restTimer.js: ms timestamp
    restTotal: "restTimerTotal",                   // restTimer.js: the rest's length, ms
    restMySeconds: "restTimerMySeconds",           // restTimer.js: my rest time, offline
    restSideSeconds: "restTimerSideSeconds",       // restTimer.js: between sides, offline
    setTimer: "setTimer",                          // setTimer.js: a set being timed
    liveCardKey: "fitness.liveCardKey",            // liveActivity.js: { workoutId, key }
    // Where things were
    lastRoute: "fitness.lastRoute",                // router.js: { route, at }, for a cold start
    tabCopyPrefix: "fitness.tabCopy.",             // pageCopies.js: + tab, a drawn page
    // Settings kept on this phone only; these four outlast Log out (auth.js KEEP_KEYS)
    blockApps: "fitness.blockApps",                // focus.js: "1" when on
    blockAppsMinutes: "fitness.blockAppsMinutes",  // focus.js
    healthStepsAsked: "fitness.healthStepsAsked",  // health.js: "1" once Health was asked
    permissionsIntroSeen: "fitness.permissionsIntroSeen", // permissions.js: "1"
    videoAccount: "fitness.videoAccount",          // setVideo.js: this account's id, for video keys
    videoTidiedOn: "fitness.videoTidiedOn",        // setVideo.js: the day the video tidy-up last ran
    videoBackup: "fitness.videoBackup",            // setVideoBackup.js: { [account id]: { on, wifiOnly, asked, reprocessed, completes, synced } }
    // sessionStorage (this visit)
    homeDay: "fitness.homeDay",                    // home.js: { day, on }
    bodyweightFrom: "fitness.bodyweightFrom",      // bodyweight.js: "home" | "settings"
    stepsFrom: "fitness.stepsFrom"                 // steps.js: "home" | "settings"
};

// store: "local" (default) or "session". Reached inside the try: merely
// touching window.localStorage can throw when storage is turned off.
function storeOf(store) {
    return store === "session" ? window.sessionStorage : window.localStorage;
}

export function readText(key, store = "local") {
    try { return storeOf(store).getItem(key); } catch (e) { return null; }
}

// value null or undefined removes the key.
export function writeText(key, value, store = "local") {
    try {
        if (value == null) storeOf(store).removeItem(key);
        else storeOf(store).setItem(key, String(value));
    } catch (e) { /* not kept */ }
}

export function forget(key, store = "local") {
    writeText(key, null, store);
}

// The parsed value, or null (none, unreadable, or not JSON).
export function readJson(key, store = "local") {
    try { return JSON.parse(storeOf(store).getItem(key)); } catch (e) { return null; }
}

// A falsy value (null, undefined) removes the key.
export function writeJson(key, value, store = "local") {
    try {
        if (value) storeOf(store).setItem(key, JSON.stringify(value));
        else storeOf(store).removeItem(key);
    } catch (e) { /* not kept */ }
}

// A "1" flag. unreadable: what to answer when storage can't be read.
export function readFlag(key, unreadable = false) {
    try { return storeOf("local").getItem(key) === "1"; } catch (e) { return unreadable; }
}

export function writeFlag(key, on) {
    writeText(key, on ? "1" : null);
}
