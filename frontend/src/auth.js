// Login token from POST /auth/login or /auth/signup, sent on every other
// request as "Authorization: Bearer <token>" (api.js). The server keeps
// only its hash and drops it after 90 days unused.
//
// Security note: localStorage is readable by any JS running on this
// origin, so a stored XSS bug would expose the token (views escape what
// they render for that reason). In the native app it moves to the
// Keychain.

const TOKEN_KEY = "fitness.authToken";

/* Set once anyone has been logged in on this device (kept on Log out), so
   a logged-out app opens on Log in rather than the first-time Welcome. */
const LOGGED_IN_BEFORE_KEY = "fitness.loggedInBefore";

// The shared key used before accounts; nothing reads it any more.
try { localStorage.removeItem("fitness.apiKey"); } catch (e) { /* ignore */ }

export function getToken() {
    try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; }
}

export function setToken(token) {
    localStorage.setItem(TOKEN_KEY, token);
    rememberLoggedInHere();
}

export function rememberLoggedInHere() {
    try { localStorage.setItem(LOGGED_IN_BEFORE_KEY, "1"); } catch (e) { /* ignore */ }
}

export function hasLoggedInHere() {
    try { return localStorage.getItem(LOGGED_IN_BEFORE_KEY) === "1"; } catch (e) { return false; }
}

export function clearToken() {
    try { localStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ }
}

/* Everything an account leaves on this device, for Log out, Delete account
   and a login the server turned down (api.js): every fitness.* key (the
   token, drafts, the started workout, today's exercise changes, the last
   route, ...), every restTimer* key, and all of sessionStorage (Home's day,
   the Bodyweight range). Kept: fitness.loggedInBefore (a logged-out app
   opens on Log in, not Welcome) and fitness.apiBase (which server, not
   whose data). The caller reloads, so nothing is left in memory either. */
const KEEP_KEYS = [LOGGED_IN_BEFORE_KEY, "fitness.apiBase"];

export function clearAccountStorage() {
    try {
        const doomed = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key === null || KEEP_KEYS.includes(key)) continue;
            if (key.startsWith("fitness.") || key.startsWith("restTimer")) doomed.push(key);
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
