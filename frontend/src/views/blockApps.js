import { clearNavGuard } from "../components/bottomNav.js";
import { setRoute } from "../router.js";
import {
    focusStatus, blockAppsOn, setBlockAppsOn, authorizeFocus, pickAllowedApps
} from "../utils/focus.js";

/* Settings › Block apps (iPhone app only, utils/focus.js): a switch to
   block apps during workouts, and the apps that stay allowed, picked in
   Apple's own picker. Turning it on asks for Screen Time permission first
   (once), and opens the picker if no apps are picked yet. */

// As many as WorkoutFocus.swift's Apple picker lets through (its Done waits).
export const MAX_ALLOWED_APPS = 5;

// "On · 4 apps allowed" / "Off", under the row on Settings.
export function blockAppsSummary(status) {
    if (!blockAppsOn()) return "Off";
    return `On · ${allowedText(status ? status.allowedCount : 0)}`;
}

function allowedText(n) {
    if (n === 0) return "no apps allowed";
    return n === 1 ? "1 app allowed" : `${n} apps allowed`;
}

export async function renderBlockAppsPage() {
    clearNavGuard();
    setRoute("#/settings/focus");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top">
            <button type="button" class="back-link" id="focus-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Settings</button>
        </div>
        <h2 class="page-title">Block apps</h2>
        <div class="section-label">During a workout</div>
        <div class="settings-card settings-panel" id="focus-settings">
            <div class="settings-switch-row">
                <span class="settings-row-text">
                    <span class="settings-row-label" id="focus-switch-label">Block apps</span>
                    <span class="settings-row-sub">From Start until you finish</span>
                </span>
                <button type="button" class="settings-switch" id="focus-switch" role="switch"
                        aria-checked="false" aria-labelledby="focus-switch-label">
                    <span class="settings-switch-knob"></span>
                </button>
            </div>
            <span class="rest-settings-status" id="focus-status" role="status"></span>
        </div>
        <div class="settings-card settings-actions">
            <button type="button" class="settings-row" id="focus-apps-btn">
                <span class="settings-row-text">
                    <span class="settings-row-label">Allowed apps</span>
                    <span class="settings-row-sub" id="focus-apps-sub">…</span>
                </span>
                <span class="home-chevron" aria-hidden="true">&#8250;</span>
            </button>
        </div>
        <p class="settings-hint">Pick up to ${MAX_ALLOWED_APPS} apps to keep during a workout; everything else is blocked until you finish. Phone, Messages, Clock, Health and Settings always work.</p>
    `;
    const back = document.getElementById("focus-back-btn");
    back.onclick = async function() {
        const { renderSettingsPage } = await import("./settings.js");
        renderSettingsPage();
    };
    const toggle = document.getElementById("focus-switch");
    const statusLine = document.getElementById("focus-status");
    const appsBtn = document.getElementById("focus-apps-btn");
    const appsSub = document.getElementById("focus-apps-sub");

    let status = await focusStatus();
    if (!toggle.isConnected) return;
    if (!status) {
        document.getElementById("focus-settings").innerHTML =
            `<span class="rest-settings-status error">Blocking apps needs the iPhone app on iOS 16 or later.</span>`;
        appsBtn.disabled = true;
        appsSub.textContent = "";
        return;
    }

    function draw() {
        toggle.setAttribute("aria-checked", String(blockAppsOn()));
        appsSub.textContent = `${allowedText(status.allowedCount)} (up to ${MAX_ALLOWED_APPS})`;
    }
    function say(text, isError = false) {
        statusLine.textContent = text;
        statusLine.classList.toggle("error", isError);
    }

    let busy = false;
    async function pick() {
        const result = await pickAllowedApps();
        if (result && typeof result.allowedCount === "number") status.allowedCount = result.allowedCount;
        if (toggle.isConnected) draw();
    }

    toggle.onclick = async function() {
        if (busy) return;
        busy = true;
        say("");
        try {
            if (blockAppsOn()) {
                setBlockAppsOn(false);
                return;
            }
            // Apple's permission first (Face ID or passcode, once).
            if (!status.authorized) {
                status.authorized = await authorizeFocus();
                if (!status.authorized) {
                    if (toggle.isConnected) say("Screen Time permission is needed. Try again, and allow it.", true);
                    return;
                }
            }
            if (status.allowedCount === 0) await pick();
            setBlockAppsOn(true);
        } catch (e) {
            if (toggle.isConnected) say("Couldn't change it. Try again.", true);
        } finally {
            busy = false;
            if (toggle.isConnected) draw();
        }
    };

    appsBtn.onclick = async function() {
        if (busy) return;
        busy = true;
        say("");
        try {
            // The picker only lists apps once Screen Time access is given.
            if (!status.authorized) {
                status.authorized = await authorizeFocus();
                if (!status.authorized) {
                    if (toggle.isConnected) say("Screen Time permission is needed. Try again, and allow it.", true);
                    return;
                }
            }
            await pick();
        } catch (e) {
            if (toggle.isConnected) say("Couldn't open the app list. Try again.", true);
        } finally {
            busy = false;
        }
    };
    draw();
}
