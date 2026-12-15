import { clearNavGuard } from "../components/bottomNav.js";
import { showConfirmModal } from "../components/modals.js";
import { setRoute } from "../router.js";
import { fetchMe, logout, logoutEverywhere, changePassword, deleteAccount, firstServerError } from "../api.js";
import { wireShow } from "../components/passwordField.js";
import { clearAccountAndReload } from "../auth.js";
import { policyContent } from "./login.js";
import { backLinkHtml } from "../components/backLink.js";
import { showNotice } from "./settingsNotice.js";
import { deleteAllMySetVideos } from "../utils/setVideo.js";
import { endLiveCard } from "../utils/liveActivity.js";
import { forget } from "../utils/reminders.js";
import { unblockNow } from "../utils/focus.js";

/* Leaving the account: Log out, Log out everywhere and Delete account;
   and the Change password and Privacy policy pages. */

export async function logOut() {
    const confirmed = await showConfirmModal("Log out on this device?", "Log out");
    if (!confirmed) return;
    document.getElementById("settings-logout-btn").disabled = true;
    // Logged out on this device even if the server can't be reached; the
    // token then just lapses unused.
    try { await logout(); } catch (e) { /* offline */ }
    endLoginOnThisDevice();
}

// Unlike Log out, this must reach the server: it's what ends the logins on
// the other devices.
export async function logOutEverywhere() {
    const confirmed = await showConfirmModal(
        "Log out on all devices? You'll need to log in again on each one.", "Log out everywhere");
    if (!confirmed) return;
    const button = document.getElementById("settings-logout-all-btn");
    button.disabled = true;
    try {
        await logoutEverywhere();
    } catch (e) {
        button.disabled = false;
        showNotice("Unable to log out everywhere. Check your connection and try again.", true);
        return;
    }
    endLoginOnThisDevice();
}

function endLoginOnThisDevice() {
    // On the phone, a workout in progress leaves nothing behind: the Lock
    // Screen card goes, its reminders are cancelled and apps are unblocked
    // (Refactor Plan 2, S2-02). Each is sent before the reload.
    endLiveCard();
    forget("rest", "idle");
    unblockNow();
    // The next account mustn't inherit anything: drafts, the started
    // workout, the last route, the rest timer, Home's day, ... A fresh
    // start with no token then opens the login page.
    clearAccountAndReload();
}

/* Delete account: what goes, then the password again and a red Delete
   my account, with one more "are you sure". Afterwards this device is
   logged out (as Log out does) and the login page shows. */
export function renderDeleteAccountPage() {
    clearNavGuard();
    setRoute("#/settings/delete-account");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top task-flow">
            ${backLinkHtml("delete-back-btn", "Settings")}
        </div>
        <h2 class="page-title">Delete account</h2>
        <form class="auth-panel" id="delete-form" novalidate>
            <p class="delete-account-warning">This deletes your account and everything in it for good: workouts, history, records, plans, bodyweight and your profile. It can't be undone.</p>
            <input type="email" id="delete-username" autocomplete="username" hidden>
            <div class="auth-field">
                <label class="onb-label" for="delete-password">Password</label>
                <div class="auth-password-row onb-password-row">
                    <input id="delete-password" type="password" autocomplete="current-password">
                    <button type="button" class="onb-show" id="delete-show"
                            aria-controls="delete-password"></button>
                </div>
            </div>
            <p class="auth-error" id="delete-error" role="alert" hidden></p>
            <button type="submit" class="big-btn auth-submit btn-danger" id="delete-submit">Delete my account</button>
        </form>
    `;
    const form = document.getElementById("delete-form");
    const password = document.getElementById("delete-password");
    const show = document.getElementById("delete-show");
    const error = document.getElementById("delete-error");
    const submit = document.getElementById("delete-submit");

    document.getElementById("delete-back-btn").onclick = openSettings;
    fetchMe().then(function(me) {
        const username = document.getElementById("delete-username");
        if (username) username.value = me.email;
    }).catch(function() { /* only the password manager misses out */ });

    function showError(message) {
        error.textContent = message;
        error.hidden = !message;
    }
    const setShown = wireShow(show, [password]);

    form.onsubmit = async function(e) {
        e.preventDefault();
        setShown(false);
        if (!password.value) {
            showError("Password is required.");
            return;
        }
        showError("");
        const sure = await showConfirmModal(
            "Delete your account and all of its data? This can't be undone.", "Delete account");
        if (!sure) return;
        submit.disabled = true;
        try {
            const result = await deleteAccount(password.value);
            if (!result.ok) {
                showError(serverMessage(result));
                submit.disabled = false;
                return;
            }
        } catch (err) {
            showError("Unable to connect to the server. Please try again.");
            submit.disabled = false;
            return;
        }
        // The account's set videos on this phone go with it (before the
        // account's id is forgotten; another account's stay).
        await deleteAllMySetVideos();
        endLoginOnThisDevice();
    };

    setShown(false);
}

/* Settings › Privacy policy: privacy.html's content inside the app, as on
   sign-up (the policy brings its own title). No tab bar while reading
   (.task-flow), like Settings itself; ‹ Settings is the way out. */
export async function renderPrivacyPage() {
    clearNavGuard();
    setRoute("#/settings/privacy");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top task-flow">
            ${backLinkHtml("privacy-back-btn", "Settings")}
        </div>
        <div class="onb-policy" id="settings-policy">Loading…</div>
    `;
    document.getElementById("app-scroll").scrollTo(0, 0);
    document.getElementById("privacy-back-btn").onclick = openSettings;
    const box = document.getElementById("settings-policy");
    try {
        const content = await policyContent();
        if (box.isConnected) box.replaceChildren(...content);
    } catch (e) {
        if (box.isConnected) box.textContent = "Couldn't load the privacy policy. Check your connection and try again.";
    }
}

/* Current password, then the new one twice, each with a Show/Hide (the
   same parts as the login page, styles/pages/auth.css). On success
   other devices are logged out and this one carries on. */
export function renderChangePasswordPage() {
    clearNavGuard();
    setRoute("#/settings/password");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top task-flow">
            ${backLinkHtml("password-back-btn", "Settings")}
        </div>
        <h2 class="page-title">Change password</h2>
        <!-- Laid out like the Log in card (views/login.js): small capital
             labels, Show / Hide as a pink word inside the box. -->
        <form class="auth-panel" id="password-form" novalidate>
            <input type="email" id="password-username" autocomplete="username" hidden>
            <div class="auth-field">
                <label class="onb-label" for="password-current">Current password</label>
                <div class="auth-password-row onb-password-row">
                    <input id="password-current" type="password" autocomplete="current-password">
                    <button type="button" class="onb-show" id="password-show"
                            aria-controls="password-current"></button>
                </div>
            </div>
            <div class="auth-field">
                <label class="onb-label" for="password-new">New password</label>
                <div class="auth-password-row onb-password-row">
                    <input id="password-new" type="password" autocomplete="new-password">
                    <button type="button" class="onb-show" id="password-show-new"
                            aria-controls="password-new password-confirm"></button>
                </div>
                <span class="auth-hint">At least 8 characters.</span>
            </div>
            <div class="auth-field">
                <label class="onb-label" for="password-confirm">Confirm new password</label>
                <input id="password-confirm" type="password" autocomplete="new-password">
            </div>
            <p class="auth-error" id="password-error" role="alert" hidden></p>
            <p class="auth-hint password-note">Your other devices will be logged out.</p>
            <button type="submit" class="big-btn auth-submit" id="password-submit">Change password</button>
        </form>
    `;
    const form = document.getElementById("password-form");
    const current = document.getElementById("password-current");
    const next = document.getElementById("password-new");
    const confirm = document.getElementById("password-confirm");
    const show = document.getElementById("password-show");
    const showNew = document.getElementById("password-show-new");
    const error = document.getElementById("password-error");
    const submit = document.getElementById("password-submit");

    document.getElementById("password-back-btn").onclick = openSettings;

    // Lets iOS update the saved password for this account.
    fetchMe().then(function(me) {
        const username = document.getElementById("password-username");
        if (username) username.value = me.email;
    }).catch(function() { /* only the password manager misses out */ });

    function showError(message) {
        error.textContent = message;
        error.hidden = !message;
    }

    // Each Show/Hide covers its own field; the new password's also covers
    // its confirmation, as on the sign-up page.
    const setCurrentShown = wireShow(show, [current], "current password");
    const setNewShown = wireShow(showNew, [next, confirm], "new password");
    function setPasswordsShown(shown) {
        setCurrentShown(shown);
        setNewShown(shown);
    }

    // What to tell the user, in the order they'd fix it.
    function problem() {
        if (!current.value) return "Current password is required.";
        if (!next.value) return "New password is required.";
        if (next.value.length < 8) return "Password must be at least 8 characters.";
        if (!confirm.value) return "Password confirmation is required.";
        if (confirm.value !== next.value) return "Passwords do not match.";
        return "";
    }


    form.onsubmit = async function(e) {
        e.preventDefault();
        // Back to dots first: iOS offers to save only from password fields.
        setPasswordsShown(false);
        const message = problem();
        if (message) {
            showError(message);
            return;
        }
        showError("");
        submit.disabled = true;
        try {
            const result = await changePassword(current.value, next.value);
            if (!result.ok) {
                showError(serverMessage(result));
                return;
            }
            openSettings("Password changed. Other devices have been logged out.");
        } catch (err) {
            showError("Unable to connect to the server. Please try again.");
        } finally {
            submit.disabled = false;
        }
    };

    setPasswordsShown(false);
}

// The server's explanation, reworded where its validation text is technical.
function serverMessage(result) {
    const first = firstServerError(result);
    if (first && first.field === "newPassword" && result.status === 400) return "Password must be 8 to 72 characters.";
    if (first && first.message) return first.message;
    return "Something went wrong. Please try again.";
}

// Settings, loaded when needed: settings.js imports this file.
async function openSettings(notice) {
    const { renderSettingsPage } = await import("./settings.js");
    renderSettingsPage(typeof notice === "string" ? notice : "");
}
