import { setActiveTab, clearNavGuard } from "../components/bottomNav.js";
import { showConfirmModal } from "../components/modals.js";
import { setRoute } from "../router.js";
import { fetchMe, logout, logoutEverywhere, changePassword, deleteAccount, saveRestSeconds, saveShowWorkoutTimer, saveRestTimerOn, saveSideRest, fetchBodyWeightSummary, keptBodyWeightSummary,
    keptPhoto, fetchPhoto, uploadPhoto, deletePhoto } from "../api.js";
import { showActionMenu } from "../components/actionMenu.js";
import { squarePhoto } from "../utils/photo.js";
import {
    getRestSeconds, restTimerOn, turnRestTimerOff, getSideRestSeconds, sideRestOn, formatRest, QUICK_TIMES, STEP_SECONDS, MIN_REST_SECONDS, MAX_REST_SECONDS
} from "../components/restTimer.js";
import { showWorkoutTimer } from "../components/workoutStopwatch.js";
import { clearAccountAndReload } from "../auth.js";
import { state } from "../state.js";
import { renderProfilePage } from "./profile.js";
import { renderBodyWeightPage } from "./bodyweight.js";
import { renderStepsPage } from "./steps.js";
import { renderBlockAppsPage, blockAppsSummary } from "./blockApps.js";
import { focusStatus } from "../utils/focus.js";
import { healthAvailable, stepsAsked, recentSteps, loadStepGoals, currentStepGoal } from "../utils/steps.js";
import { escapeHtml } from "../utils/format.js";
import { alignPinnedHead } from "../utils/pageStrip.js";
import { policyContent } from "./login.js";

/* Settings — opened from the gear on Home: a card with who's logged in,
   then rows in sections, each with a line saying what's set:
   You (Profile, Bodyweight, Steps), Workouts (Timers, and in the iPhone
   app Block apps), Account (Change password,
   Privacy policy, Log out, Log out everywhere, Delete account).
   No tab bar (bottom-nav.css .task-flow): ‹ Home is the way out. Home,
   the title and who's logged in stay put (layout/page.css .pinned-head);
   from You down scrolls under them. */

// notice: a line to show once, e.g. after changing the password.
export async function renderSettingsPage(notice = "") {
    clearNavGuard();
    setRoute("#/settings");
    const container = document.getElementById("app-content");
    const name = state.profile && state.profile.name ? state.profile.name : "";
    const row = (id, label, sub, cls = "") => `
            <button type="button" class="settings-row${cls}" id="${id}">
                <span class="settings-row-text">
                    <span class="settings-row-label">${label}</span>
                    ${sub !== null ? `<span class="settings-row-sub" id="${id}-sub">${sub}</span>` : ""}
                </span>
                ${cls ? "" : `<span class="home-chevron" aria-hidden="true">&#8250;</span>`}
            </button>`;
    container.innerHTML = `
        <div class="pinned-head settings-head">
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="settings-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Home</button>
        </div>
        <h2 class="page-title">Settings</h2>
        <p class="settings-notice" id="settings-notice" role="status" hidden></p>
        <div class="settings-card settings-me">
            <button type="button" class="settings-avatar-btn" id="settings-avatar-btn" aria-label="Profile photo" aria-haspopup="menu">
                <span class="settings-avatar" id="settings-avatar"></span>
                <span class="settings-avatar-badge" aria-hidden="true">${CAMERA}</span>
            </button>
            <input type="file" class="settings-photo-input" id="settings-photo-input" accept="image/*" tabindex="-1" aria-hidden="true">
            <span class="settings-row-text">
                <span class="settings-name" id="settings-name"${name ? "" : " hidden"}>${escapeHtml(name)}</span>
                <span class="settings-email" id="settings-email">…</span>
            </span>
        </div>
        </div>
        <div class="section-label">You</div>
        <div class="settings-card settings-actions">
            ${row("settings-profile-btn", "Profile", "Name, weekly goal")}
            ${row("settings-bodyweight-btn", "Bodyweight", "")}
            ${row("settings-steps-btn", "Steps", stepsSummary(null))}
        </div>
        <div class="section-label">Workouts</div>
        <div class="settings-card settings-actions">
            ${row("settings-rest-btn", "Timers", timersSummary())}
            ${row("settings-focus-btn", "Block apps", "", "")}
            ${healthAvailable() ? row("settings-perm-btn", "Permissions", "Steps, notifications, Screen Time") : ""}
        </div>
        <div class="section-label">Account</div>
        <div class="settings-card settings-actions">
            ${row("settings-password-btn", "Change password", null)}
            ${row("settings-privacy-btn", "Privacy policy", null)}
            ${row("settings-logout-btn", "Log out", null, " danger")}
            ${row("settings-logout-all-btn", "Log out everywhere", null, " danger")}
            ${row("settings-delete-btn", "Delete account", null, " danger")}
        </div>
    `;
    alignPinnedHead(container.querySelector(".pinned-head"));
    document.getElementById("app-scroll").scrollTo(0, 0);
    showNotice(notice);
    document.getElementById("settings-back-btn").onclick = function() { setActiveTab("home"); };
    document.getElementById("settings-profile-btn").onclick = function() { renderProfilePage(); };
    document.getElementById("settings-bodyweight-btn").onclick = function() { renderBodyWeightPage({ from: "settings" }); };
    showBodyweightSummary();
    wirePhoto((name || "?").charAt(0).toUpperCase());
    document.getElementById("settings-steps-btn").onclick = function() { renderStepsPage({ from: "settings" }); };
    showStepsSummary();
    document.getElementById("settings-password-btn").onclick = function() { renderChangePasswordPage(); };
    document.getElementById("settings-privacy-btn").onclick = function() { renderPrivacyPage(); };
    document.getElementById("settings-logout-btn").onclick = logOut;
    document.getElementById("settings-logout-all-btn").onclick = logOutEverywhere;
    document.getElementById("settings-delete-btn").onclick = function() { renderDeleteAccountPage(); };
    document.getElementById("settings-rest-btn").onclick = function() { renderRestTimerPage(); };
    document.getElementById("settings-focus-btn").onclick = function() { renderBlockAppsPage(); };
    const permBtn = document.getElementById("settings-perm-btn");
    if (permBtn) permBtn.onclick = async function() {
        const { renderPermissionsPage } = await import("./permissions.js");
        renderPermissionsPage();
    };
    showBlockAppsRow();

    try {
        const me = await fetchMe();
        const email = document.getElementById("settings-email");
        if (email) email.textContent = me.email;
        if (!name && me.email) setAvatarLetter(me.email.charAt(0).toUpperCase());
    } catch (e) {
        const email = document.getElementById("settings-email");
        if (email) email.textContent = "Unavailable";
    }
}

// Only where it can work (the iPhone app with the plugin, iOS 16+).
async function showBlockAppsRow() {
    const rowEl = document.getElementById("settings-focus-btn");
    rowEl.hidden = true;
    const status = await focusStatus();
    if (!rowEl.isConnected) return;
    if (!status) { rowEl.remove(); return; }   // so Timers is the last row
    document.getElementById("settings-focus-btn-sub").textContent = blockAppsSummary(status);
    rowEl.hidden = false;
}

// "Rest 3:00 · one side 0:30 · stopwatch on", under Timers.
function timersSummary() {
    const rest = !restTimerOn() ? "Rest off"
        : `Rest ${formatRest(getRestSeconds())}` + (sideRestOn() ? ` · one side ${formatRest(getSideRestSeconds())}` : "");
    return `${rest} · stopwatch ${showWorkoutTimer() ? "on" : "off"}`;
}

/* "72.4 kg · 2 days ago" under Bodyweight: as last read this session at
   once, then the server's. */
async function showBodyweightSummary() {
    const today = new Date().toLocaleDateString("en-CA");
    const draw = function(summary) {
        const sub = document.getElementById("settings-bodyweight-btn-sub");
        if (!sub || !summary) return;
        const latest = summary.latest;
        sub.textContent = latest ? `${latest.weightKg.toFixed(1)} kg · ${daysAgoText(latest.date, today)}` : "No weigh-ins yet";
    };
    draw(keptBodyWeightSummary(today));
    try { draw(await fetchBodyWeightSummary(today)); } catch (e) { /* the line stays as it was */ }
}

/* "Goal 10,000 · 3-day streak" under Steps: the goal saved with the
   account, and a streak from Apple Health when there is one (none in a
   browser or before Health is connected: just the goal). Like Home's
   tile, the last 7 days first, further back only for a longer run. */

function stepsSummary(streak) {
    const goal = `Goal ${currentStepGoal().toLocaleString("en-NZ")}`;
    return streak > 0 ? `${goal} · ${streak}-day streak` : goal;
}

async function showStepsSummary() {
    const draw = function(streak) {
        const sub = document.getElementById("settings-steps-btn-sub");
        if (sub) sub.textContent = stepsSummary(streak);
    };
    let goals = [];
    try { goals = await loadStepGoals(); } catch (e) { /* the goal as known */ }
    draw(null);
    if (!healthAvailable() || !stepsAsked()) return;
    try {
        draw((await recentSteps(goals)).streak.current);
    } catch (e) { /* just the goal */ }
}

function daysAgoText(iso, today) {
    const days = Math.round((new Date(today) - new Date(iso)) / 86400000);
    return days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}

/* Timers page (Settings → Timers), both saved with the account:
   - Workout stopwatch: on / off. A tap saves at once; if the save fails
     the switch goes back.
   - Rest timer: on / off (does logging a set start a rest), saved the same
     way. When on, its length: − / + in 15 s steps (0:15 to 10:00) or one
     of the 8 quick times. Each change shows at once and saves shortly
     after the last tap, so tapping + four times is one save.
   - One-side rest: the same card, for the rest after the first side of a
     one-sided set (on, 0:30 until set); shown while the rest timer is on.
   Needs the profile they're saved on; if that couldn't be loaded (offline
   start), it says so. The route stays #/settings/rest (the page's old
   name) so saved links and the last-route restore keep working. */
const REST_SAVE_DELAY_MS = 600;

export function renderRestTimerPage() {
    clearNavGuard();
    setRoute("#/settings/rest");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="rest-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Settings</button>
        </div>
        <h2 class="page-title">Timers</h2>
        <div class="section-label">During a workout</div>
        <div class="settings-card settings-panel" id="stopwatch-settings">
            <div class="settings-switch-row">
                <span class="settings-row-text">
                    <span class="settings-row-label" id="stopwatch-switch-label">Workout stopwatch</span>
                    <span class="settings-row-sub">Show it during a workout</span>
                </span>
                <button type="button" class="settings-switch" id="stopwatch-switch" role="switch"
                        aria-checked="true" aria-labelledby="stopwatch-switch-label">
                    <span class="settings-switch-knob"></span>
                </button>
            </div>
            <span class="rest-settings-status" id="stopwatch-status" role="status"></span>
        </div>
        <div class="section-label">Between sets</div>
        ${restCardHtml("rest", "Rest timer", "Start a rest after each set")}
        ${restCardHtml("side-rest", "One-side rest", "Between the two sides of a set")}
    `;
    document.getElementById("rest-back-btn").onclick = function() { renderSettingsPage(); };
    if (!state.profile) {
        document.getElementById("side-rest-settings").remove();
        for (const id of ["stopwatch-settings", "rest-settings"]) {
            document.getElementById(id).innerHTML =
                `<span class="rest-settings-status error">Couldn't load your settings. Check your connection and try again.</span>`;
        }
        return;
    }
    setUpStopwatchSetting();
    setUpRestSettings();
}

function setUpStopwatchSetting() {
    const toggle = document.getElementById("stopwatch-switch");
    const status = document.getElementById("stopwatch-status");
    let saving = false;

    function draw(on) {
        toggle.setAttribute("aria-checked", String(on));
    }

    function setStatus(text, isError = false) {
        status.textContent = text;
        status.classList.toggle("error", isError);
    }

    toggle.onclick = async function() {
        if (saving) return;
        const on = toggle.getAttribute("aria-checked") !== "true";
        draw(on);
        setStatus("");
        saving = true;
        try {
            const profile = await saveShowWorkoutTimer(on);
            if (state.profile) state.profile.showWorkoutTimer = profile.showWorkoutTimer;
        } catch (e) {
            draw(!on);
            if (status.isConnected) setStatus("Couldn't save. Check your connection and try again.", true);
        } finally {
            saving = false;
        }
    };
    draw(showWorkoutTimer());
}

/* A rest card: its switch, and while on its length (− / + and the quick
   times). Both rests use it; its ids start with the prefix. */
function restCardHtml(prefix, label, sub) {
    return `
        <div class="settings-card settings-panel rest-settings" id="${prefix}-settings">
            <div class="settings-switch-row">
                <span class="settings-row-text">
                    <span class="settings-row-label" id="${prefix}-switch-label">${label}</span>
                    <span class="settings-row-sub">${sub}</span>
                </span>
                <button type="button" class="settings-switch" id="${prefix}-switch" role="switch"
                        aria-checked="true" aria-labelledby="${prefix}-switch-label">
                    <span class="settings-switch-knob"></span>
                </button>
            </div>
            <div class="rest-length" id="${prefix}-length">
                <div class="rest-settings-row">
                    <span class="rest-length-label">Length</span>
                    <span class="rest-stepper">
                        <button type="button" class="rest-settings-step" id="${prefix}-settings-minus"
                                aria-label="15 seconds less">−</button>
                        <span class="rest-settings-value" id="${prefix}-settings-value" aria-live="polite"></span>
                        <button type="button" class="rest-settings-step" id="${prefix}-settings-plus"
                                aria-label="15 seconds more">+</button>
                    </span>
                </div>
                <div class="rest-timer-chips" id="${prefix}-settings-chips"></div>
            </div>
            <span class="rest-settings-status" id="${prefix}-settings-status" role="status"></span>
        </div>`;
}

/* The two rests. The one-side rest card only shows while the rest timer
   is on: with it off, no set starts a rest. */
function setUpRestSettings() {
    const sideCard = document.getElementById("side-rest-settings");
    setUpRestCard("rest", {
        isOn: restTimerOn,
        seconds: getRestSeconds,
        saveOn: async on => {
            if (!on) turnRestTimerOff();
            return (await saveRestTimerOn(on)).restTimerOn;
        },
        saveSeconds: async seconds => (await saveRestSeconds(seconds)).restSeconds,
        keepOn: on => {
            if (state.profile) state.profile.restTimerOn = on;
            sideCard.hidden = !on;
        },
        keepSeconds: seconds => {
            if (state.profile) state.profile.restSeconds = seconds;
            getRestSeconds(); // keeps the offline copy in step
        }
    });
    setUpRestCard("side-rest", {
        isOn: sideRestOn,
        seconds: getSideRestSeconds,
        saveOn: async on => (await saveSideRest({ on })).sideRestOn,
        saveSeconds: async seconds => (await saveSideRest({ seconds })).sideRestSeconds,
        keepOn: on => { if (state.profile) state.profile.sideRestOn = on; },
        keepSeconds: seconds => {
            if (state.profile) state.profile.sideRestSeconds = seconds;
            getSideRestSeconds();
        }
    });
    sideCard.hidden = !restTimerOn();
}

/* One rest card. A switch tap shows at once and saves at once; if the
   save fails it goes back. A length change shows at once and saves shortly
   after the last tap, so tapping + four times is one save. keepOn and
   keepSeconds put a value on the profile (and the offline copy). */
function setUpRestCard(prefix, { isOn, seconds, saveOn, saveSeconds, keepOn, keepSeconds }) {
    const toggle = document.getElementById(`${prefix}-switch`);
    const length = document.getElementById(`${prefix}-length`);
    const value = document.getElementById(`${prefix}-settings-value`);
    const minus = document.getElementById(`${prefix}-settings-minus`);
    const plus = document.getElementById(`${prefix}-settings-plus`);
    const chips = document.getElementById(`${prefix}-settings-chips`);
    const status = document.getElementById(`${prefix}-settings-status`);

    let saved = seconds();
    let shown = saved;
    let timer = null;

    chips.innerHTML = QUICK_TIMES.map(s => `
        <button type="button" class="rest-timer-chip" data-seconds="${s}">${formatRest(s)}</button>`).join("");

    function draw() {
        value.textContent = formatRest(shown);
        minus.disabled = shown <= MIN_REST_SECONDS;
        plus.disabled = shown >= MAX_REST_SECONDS;
        chips.querySelectorAll(".rest-timer-chip").forEach(chip => {
            chip.classList.toggle("mine", Number(chip.dataset.seconds) === shown);
        });
    }

    function setStatus(text, isError = false) {
        status.textContent = text;
        status.classList.toggle("error", isError);
    }

    function choose(next) {
        shown = Math.min(MAX_REST_SECONDS, Math.max(MIN_REST_SECONDS, next));
        draw();
        setStatus("");
        clearTimeout(timer);
        timer = setTimeout(save, REST_SAVE_DELAY_MS);
    }

    async function save() {
        if (shown === saved) return;
        try {
            saved = await saveSeconds(shown);
            keepSeconds(saved);
        } catch (e) {
            // Back to what the account has, so the screen never shows a
            // time the timer won't use.
            shown = saved;
            draw();
            setStatus("Couldn't save. Check your connection and try again.", true);
        }
    }

    // On / off: saved at once; the length only shows while it's on.
    let switching = false;
    function drawSwitch(on) {
        toggle.setAttribute("aria-checked", String(on));
        length.hidden = !on;
    }
    toggle.onclick = async function() {
        if (switching) return;
        const on = toggle.getAttribute("aria-checked") !== "true";
        drawSwitch(on);
        keepOn(on);
        setStatus("");
        switching = true;
        try {
            keepOn(await saveOn(on));
        } catch (e) {
            drawSwitch(!on);
            keepOn(!on);
            if (status.isConnected) setStatus("Couldn't save. Check your connection and try again.", true);
        } finally {
            switching = false;
        }
    };
    drawSwitch(isOn());

    minus.onclick = function() { choose(shown - STEP_SECONDS); };
    plus.onclick = function() { choose(shown + STEP_SECONDS); };
    chips.querySelectorAll(".rest-timer-chip").forEach(chip => {
        chip.onclick = function() { choose(Number(chip.dataset.seconds)); };
    });
    draw();
}

/* --- Profile photo ---
   The round avatar on the card: the photo, or the name's first letter (the
   email's when there's no name). Tapping it opens a small menu: Add photo,
   or Change photo / Remove photo. Add and Change open the phone's own
   picker (library, camera, files); the picture is cropped and shrunk on
   the phone (utils/photo.js) and kept with the account. The copy kept on
   the device shows at once; the server is checked behind it. */
const CAMERA = `<svg viewBox="0 0 12 10"><path d="M4 0h4l1 1.5h2a1 1 0 0 1 1 1V9a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1V2.5a1 1 0 0 1 1-1h2z"/><circle class="lens" cx="6" cy="5.6" r="2.2"/></svg>`;
let avatarLetter = "?";
let photoUrl = null;

function setAvatarLetter(letter) {
    avatarLetter = letter;
    drawAvatar();
}

function drawAvatar() {
    const avatar = document.getElementById("settings-avatar");
    if (!avatar) return;
    avatar.classList.toggle("has-photo", !!photoUrl);
    if (photoUrl) {
        avatar.innerHTML = `<img src="${photoUrl}" alt="">`;
    } else {
        avatar.textContent = avatarLetter;
    }
}

function wirePhoto(letter) {
    avatarLetter = letter;
    const kept = keptPhoto();
    photoUrl = kept ? kept.url : null;
    drawAvatar();
    fetchPhoto().then(function(url) {
        photoUrl = url;
        drawAvatar();
    }).catch(function() { /* offline: the kept copy stays */ });

    const button = document.getElementById("settings-avatar-btn");
    const input = document.getElementById("settings-photo-input");
    button.onclick = function() {
        const pick = function() { input.value = ""; input.click(); };
        showActionMenu(button, photoUrl
            ? [{ label: "Change photo", onSelect: pick }, { label: "Remove photo", danger: true, onSelect: removePhoto }]
            : [{ label: "Add photo", onSelect: pick }]);
    };
    input.onchange = function() {
        const file = input.files && input.files[0];
        if (file) savePhoto(file);
    };
}

async function savePhoto(file) {
    const button = document.getElementById("settings-avatar-btn");
    button.classList.add("busy");
    showNotice("");
    try {
        let blob;
        try {
            blob = await squarePhoto(file);
        } catch (e) {
            showNotice("That file isn't a photo the app can use.", true);
            return;
        }
        photoUrl = await uploadPhoto(blob);
        drawAvatar();
    } catch (e) {
        showNotice(e.status === 400 ? "That file isn't a photo the app can use."
            : "Couldn't save the photo. Check your connection and try again.", true);
    } finally {
        if (document.body.contains(button)) button.classList.remove("busy");
    }
}

async function removePhoto() {
    showNotice("");
    try {
        await deletePhoto();
        photoUrl = null;
        drawAvatar();
    } catch (e) {
        showNotice("Couldn't remove the photo. Check your connection and try again.", true);
    }
}

function showNotice(message, isError = false) {
    const notice = document.getElementById("settings-notice");
    if (!notice) return;
    notice.textContent = message;
    notice.hidden = !message;
    notice.classList.toggle("error", isError);
}

async function logOut() {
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
async function logOutEverywhere() {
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
            <button type="button" class="back-link" id="delete-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Settings</button>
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

    document.getElementById("delete-back-btn").onclick = function() { renderSettingsPage(); };
    fetchMe().then(function(me) {
        const username = document.getElementById("delete-username");
        if (username) username.value = me.email;
    }).catch(function() { /* only the password manager misses out */ });

    function showError(message) {
        error.textContent = message;
        error.hidden = !message;
    }
    function setShown(shown) {
        password.type = shown ? "text" : "password";
        show.textContent = shown ? "Hide" : "Show";
        show.setAttribute("aria-pressed", String(shown));
        show.setAttribute("aria-label", (shown ? "Hide" : "Show") + " password");
    }
    show.onmousedown = function(e) { e.preventDefault(); };
    show.onclick = function() { setShown(password.type === "password"); };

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
        endLoginOnThisDevice();
    };

    setShown(false);
}

/* Current password, then the new one twice, each with a Show/Hide (the
   same parts as the login page, styles/pages/auth.css). On success
   other devices are logged out and this one carries on. */
/* Settings › Privacy policy: privacy.html's content inside the app, as on
   sign-up (the policy brings its own title). No tab bar while reading
   (.task-flow), like Settings itself; ‹ Settings is the way out. */
export async function renderPrivacyPage() {
    clearNavGuard();
    setRoute("#/settings/privacy");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="privacy-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Settings</button>
        </div>
        <div class="onb-policy" id="settings-policy">Loading…</div>
    `;
    document.getElementById("app-scroll").scrollTo(0, 0);
    document.getElementById("privacy-back-btn").onclick = function() { renderSettingsPage(); };
    const box = document.getElementById("settings-policy");
    try {
        const content = await policyContent();
        if (box.isConnected) box.replaceChildren(...content);
    } catch (e) {
        if (box.isConnected) box.textContent = "Couldn't load the privacy policy. Check your connection and try again.";
    }
}

export function renderChangePasswordPage() {
    clearNavGuard();
    setRoute("#/settings/password");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="password-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Settings</button>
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

    document.getElementById("password-back-btn").onclick = function() { renderSettingsPage(); };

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
    function setShown(button, fields, shown, what) {
        for (const field of fields) field.type = shown ? "text" : "password";
        button.textContent = shown ? "Hide" : "Show";
        button.setAttribute("aria-pressed", String(shown));
        button.setAttribute("aria-label", (shown ? "Hide " : "Show ") + what);
    }

    function setPasswordsShown(shown) {
        setShown(show, [current], shown, "current password");
        setShown(showNew, [next, confirm], shown, "new password");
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

    // Tapping Show mustn't take focus from the field being typed in.
    show.onmousedown = function(e) { e.preventDefault(); };
    show.onclick = function() { setShown(show, [current], current.type === "password", "current password"); };
    showNew.onmousedown = function(e) { e.preventDefault(); };
    showNew.onclick = function() { setShown(showNew, [next, confirm], next.type === "password", "new password"); };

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
            renderSettingsPage("Password changed. Other devices have been logged out.");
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
    const first = result.data && result.data.errors && result.data.errors[0];
    if (first && first.field === "newPassword" && result.status === 400) return "Password must be 8 to 72 characters.";
    if (first && first.message) return first.message;
    return "Something went wrong. Please try again.";
}
