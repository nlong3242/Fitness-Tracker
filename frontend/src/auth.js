// Login token from POST /auth/login or /auth/signup, sent on every other
// request as "Authorization: Bearer <token>" (api.js). The server keeps
// only its hash and drops it after 90 days unused.
//
// Security note: localStorage is readable by any JS running on this
// origin, so a stored XSS bug would expose the token (views escape what
// they render for that reason; the CSP allows only the app's own
// scripts). The iPhone app keeps it here too, in the web view's storage,
// not the Keychain; moving it there would be a native plugin of its own.

import { KEYS, readText, forget, readFlag, writeFlag } from "./utils/storage.js";

const TOKEN_KEY = KEYS.authToken;

/* Set once anyone has been logged in on this device (kept on Log out), so
   a logged-out app opens on Log in rather than the first-time Welcome. */
const LOGGED_IN_BEFORE_KEY = KEYS.loggedInBefore;

export function getToken() {
    return readText(TOKEN_KEY);
}

export function setToken(token) {
    localStorage.setItem(TOKEN_KEY, token);
    rememberLoggedInHere();
}

export function rememberLoggedInHere() {
    writeFlag(LOGGED_IN_BEFORE_KEY, true);
}

export function hasLoggedInHere() {
    return readFlag(LOGGED_IN_BEFORE_KEY);
}

function clearToken() {
    forget(TOKEN_KEY);
}

/* Everything an account leaves on this device, for Log out, Delete account
   and a login the server turned down (api.js): every fitness.* key (the
   token, drafts, today's exercise changes, the last route, ...), every
   restTimer* key, the set timer (setTimer.js; a set being timed at Log
   out would carry into the next account), and all of sessionStorage
   (Home's day, the Bodyweight range). Kept: fitness.loggedInBefore (a
   logged-out app opens on Log in, not Welcome), fitness.apiBase (which
   server, not whose data), and what belongs to this phone rather than
   the account: Block apps and its time (iOS keeps the allowed apps
   itself), and that the permissions were asked (iOS asks each once per
   phone; Steps' Health question among them). The caller reloads, so
   nothing is left in memory either. */
const KEEP_KEYS = [LOGGED_IN_BEFORE_KEY, KEYS.apiBase,
    KEYS.blockApps, KEYS.blockAppsMinutes, KEYS.permissionsIntroSeen, KEYS.healthStepsAsked];

export function clearAccountStorage() {
    try {
        const doomed = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key === null || KEEP_KEYS.includes(key)) continue;
            if (key.startsWith("fitness.") || key.startsWith("restTimer") || key === KEYS.setTimer) doomed.push(key);
        }
        for (const key of doomed) localStorage.removeItem(key);
    } catch (e) { /* storage unavailable: nothing to clear */ }
    // The token on its own too, in case the loop above couldn't run.
    clearToken();
    try { sessionStorage.clear(); } catch (e) { /* ignore */ }
}

/* clearAccountStorage, then a fresh start on the app's first page: with no
   token it opens on Log in, with nothing of the account left in memory.
   Whatever the page still writes while it goes (a route, a draft) is
   cleared again as it unloads. */
export function clearAccountAndReload() {
    clearAccountStorage();
    window.addEventListener("pagehide", clearAccountStorage);
    history.replaceState(null, "", location.pathname);
    location.reload();
}
