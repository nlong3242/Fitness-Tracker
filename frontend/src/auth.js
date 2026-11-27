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
