import { setActiveTab, clearNavGuard } from "../components/bottomNav.js";
import { setRoute } from "../utils/routes.js";
import { fetchMe, fetchBodyWeightSummary, keptBodyWeightSummary } from "../api.js";
import { getRestSeconds, restTimerOn, getSideRestSeconds, sideRestOn, formatRest } from "../components/restTimer.js";
import { showWorkoutTimer } from "../components/workoutStopwatch.js";
import { state } from "../state.js";
import { renderProfilePage } from "./profile.js";
import { renderBodyWeightPage } from "./bodyweight.js";
import { renderStepsPage } from "./steps.js";
import { renderBlockAppsPage, blockAppsSummary } from "./blockApps.js";
import { focusStatus } from "../utils/focus.js";
import { healthAvailable, stepsAsked, recentSteps, loadStepGoals, currentStepGoal } from "../utils/steps.js";
import { isNative } from "../utils/native.js";
import { escapeHtml, formatCount } from "../utils/format.js";
import { alignPinnedHead } from "../utils/pageStrip.js";
import { todayIso, daysBetween } from "../utils/dates.js";
import { backLinkHtml } from "../components/backLink.js";
import { showNotice } from "./settingsNotice.js";
import { CAMERA, setAvatarLetter, wirePhoto } from "./settingsPhoto.js";
import { logOut, logOutEverywhere, renderChangePasswordPage, renderDeleteAccountPage, renderPrivacyPage } from "./account.js";
import { renderRestTimerPage } from "./timers.js";
import { renderSetVideosPage, setVideosSummary } from "./setVideos.js";
import { setVideosAvailable, setVideoStorage } from "../utils/setVideo.js";

/* Settings — opened from the gear on Home: a card with who's logged in,
   then rows in sections, each with a line saying what's set:
   You (Profile, Bodyweight, Steps), Workouts (Timers, and in the iPhone
   app Block apps, Set videos and Permissions), Account (Change password,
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
            ${backLinkHtml("settings-back-btn", "Home")}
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
            ${setVideosAvailable() ? row("settings-videos-btn", "Set videos", "…") : ""}
            ${isNative() ? row("settings-perm-btn", "Permissions", "Steps, notifications, Screen Time, camera") : ""}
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
    const videosBtn = document.getElementById("settings-videos-btn");
    if (videosBtn) {
        videosBtn.onclick = function() { renderSetVideosPage(); };
        setVideoStorage().then(function(storage) {
            const sub = document.getElementById("settings-videos-btn-sub");
            if (sub) sub.textContent = setVideosSummary(storage);
        });
    }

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
    const today = todayIso();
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
    const goal = `Goal ${formatCount(currentStepGoal())}`;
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
    const days = daysBetween(iso, today);
    return days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
}
