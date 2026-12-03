import { clearNavGuard } from "../components/bottomNav.js";
import { setRoute } from "../router.js";
import { saveRestSeconds, saveShowWorkoutTimer, saveRestTimerOn, saveSideRest } from "../api.js";
import { getRestSeconds, restTimerOn, turnRestTimerOff, getSideRestSeconds, sideRestOn, formatRest,
    QUICK_TIMES, STEP_SECONDS, MIN_REST_SECONDS, MAX_REST_SECONDS } from "../components/restTimer.js";
import { showWorkoutTimer } from "../components/workoutStopwatch.js";
import { state } from "../state.js";
import { backLinkHtml } from "../components/backLink.js";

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
            ${backLinkHtml("rest-back-btn", "Settings")}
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
    document.getElementById("rest-back-btn").onclick = openSettings;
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

// Settings, loaded when needed: settings.js imports this file.
async function openSettings(notice) {
    const { renderSettingsPage } = await import("./settings.js");
    renderSettingsPage(typeof notice === "string" ? notice : "");
}
