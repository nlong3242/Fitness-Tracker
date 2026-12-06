/* Rest timer between sets: one per app, not per workout page.

   The countdown is an end time (Date.now() based), not a counter, and it's
   kept in localStorage: a phone that slept, a backgrounded app, a reload or
   a cold Home Screen start all come back to the right time left.

   - The ⏱ button lives in the live workout's Prev/Next bar (mountRestTimer).
     While resting it turns into a small ring with the time left inside.
     It opens a small card above the bar. Idle: the time to rest, from my
     time, with − / + (15 s) and the quick times to set it, and Start rest.
     While running: a ring countdown, with how long the rest is and
     − / + and Skip beside it.
     Starting a rest closes the card; the big ring only shows when the
     small one is tapped.
   - The rings empty as the rest runs down. Their full length is the rest's
     length, − / + included.
   - "My time" is the rest time set in Settings, saved with the account
     (profile.restSeconds; 3:00 until set). Logging a set starts rest with
     it (startRest() with no argument). A time chosen in the card is for this
     one rest only; it doesn't change my time.
   - The one-side rest (Settings; on, 0:30 until set): on a one-sided
     exercise, logging the first side of a set (R1 before L1) starts this
     shorter rest instead; the other side gets my time, as a finished set.
     Off, both sides get my time. The rest timer switch turns both off.
   - When rest is over, a pop-up on the right, just above the bottom bars
     (and the panel when open, moving as it opens or closes), says so on
     whatever page is showing, with a small buzz (utils/haptics.js). It goes
     after 10 s, or at once when tapped. */

import { remind, forget } from "../utils/reminders.js";
import { state } from "../state.js";
import { liveWorkout } from "./liveWorkout.js";
import { inLiveWorkout, returnToWorkout } from "./resumeWorkout.js";
import { doneHaptic } from "../utils/haptics.js";
import { KEYS, readText, writeText } from "../utils/storage.js";
import { setLiveRest, takeLiveRestMove, onLiveCardChanged } from "../utils/liveActivity.js";

const ENDS_AT_KEY = KEYS.restEndsAt;
const TOTAL_KEY = KEYS.restTotal;
// The account's rest time as last seen, for when the profile couldn't be
// loaded (offline start).
const SECONDS_KEY = KEYS.restMySeconds;
const SIDE_SECONDS_KEY = KEYS.restSideSeconds;
const DEFAULT_SIDE_REST_SECONDS = 30;
export const QUICK_TIMES = [30, 45, 60, 90, 120, 180, 240, 300];
const DEFAULT_REST_SECONDS = 180;
export const MIN_REST_SECONDS = 15;
export const MAX_REST_SECONDS = 600;
export const STEP_SECONDS = 15;
const POPUP_MS = 10000;
// A rest that ran out while the app was closed still gets its pop-up when
// the app comes back soon after; much later it's no news, so it's dropped.
const LATE_POPUP_MS = 5 * 60 * 1000;
// Within this of its end, a rest's pop-up is on time (the app was open).
const ON_TIME_MS = 2000;

let endsAt = null;
// The rest's full length in ms (what a full ring stands for).
let totalMs = null;
let ticker = null;
let popupTimer = null;
let popupFollow = null;
// The mounted bar button and panel, while the live workout page shows them.
let ui = null;
// The time chosen in the idle card (seconds); my time each time it opens.
let chosenSeconds = null;

function readNumber(key) {
    const value = Number(readText(key));
    return Number.isFinite(value) && value > 0 ? value : null;
}

// Not kept (storage refused): the timer still runs for this visit.
function write(key, value) {
    writeText(key, value);
}

// Whether there is a rest timer (Settings; on until turned off): logging
// a set starts a rest, and the workout's bar has the ⏱.
export function restTimerOn() {
    return !state.profile || state.profile.restTimerOn !== false;
}

// "My time": the account's rest time from Settings.
export function getRestSeconds() {
    const fromProfile = state.profile && state.profile.restSeconds;
    if (fromProfile) {
        if (readNumber(SECONDS_KEY) !== fromProfile) write(SECONDS_KEY, fromProfile);
        return fromProfile;
    }
    return readNumber(SECONDS_KEY) || DEFAULT_REST_SECONDS;
}

// Whether the first side of a one-sided set gets the one-side rest (Settings; on until turned off).
export function sideRestOn() {
    return !state.profile || state.profile.sideRestOn !== false;
}

// The one-side rest's length from Settings (0:30 until set).
export function getSideRestSeconds() {
    const fromProfile = state.profile && state.profile.sideRestSeconds;
    if (fromProfile) {
        if (readNumber(SIDE_SECONDS_KEY) !== fromProfile) write(SIDE_SECONDS_KEY, fromProfile);
        return fromProfile;
    }
    return readNumber(SIDE_SECONDS_KEY) || DEFAULT_SIDE_REST_SECONDS;
}

/* The rest after logging a set: the one-side rest when it's the first side
   of a set (firstSide) and that rest is on, otherwise my time. Nothing
   when the rest timer is off. */
export function restAfterSet(firstSide) {
    if (!restTimerOn()) return;
    if (firstSide && sideRestOn()) startRest(getSideRestSeconds());
    else startRest();
}

function isResting() {
    return endsAt !== null;
}

function msLeft() {
    return endsAt === null ? 0 : Math.max(0, endsAt - Date.now());
}

function secondsLeft() {
    return Math.ceil(msLeft() / 1000);
}

// How much of the ring is still full: 1 at the start, 0 when rest is over.
function fractionLeft() {
    if (endsAt === null || !totalMs) return 0;
    return Math.min(1, msLeft() / totalMs);
}

// Quick times: 1:30.
export function formatRest(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
}

// Inside the rings: 01:30, like a clock (setTimer.js's formatClock has
// no leading zero).
function ringClock(seconds) {
    return formatRest(seconds).padStart(5, "0");
}

/* Starts (or restarts) rest. With no argument it uses my time; a number is
   a quick time picked for this rest only. */
function startRest(seconds) {
    const length = seconds !== undefined ? seconds : getRestSeconds();
    totalMs = length * 1000;
    endsAt = Date.now() + totalMs;
    write(ENDS_AT_KEY, endsAt);
    write(TOTAL_KEY, totalMs);
    setLiveRest(endsAt, totalMs);
    remindRestOver();
    hidePopup();
    startTicking();
    render();
}

// − / + while resting. Taking it to 0:00 ends the rest.
function adjustRest(deltaSeconds) {
    if (endsAt === null) return;
    endsAt += deltaSeconds * 1000;
    totalMs = Math.max(1, totalMs + deltaSeconds * 1000);
    write(ENDS_AT_KEY, endsAt);
    write(TOTAL_KEY, totalMs);
    setLiveRest(endsAt, totalMs);
    remindRestOver();
    tick();
}

// Stop, Finish and Discard: no pop-up.
export function stopRest() {
    clear();
    render();
}

// Rest timer turned off in Settings: any rest stops now, with no pop-up.
export function turnRestTimerOff() {
    clear();
    hidePopup();
    render();
}

// A notification when the rest ends, for when the app isn't on screen.
function remindRestOver() {
    remind("rest", endsAt, "Rest's over", "Time for your next set.");
}

function clear() {
    forget("rest");
    endsAt = null;
    totalMs = null;
    write(ENDS_AT_KEY, null);
    write(TOTAL_KEY, null);
    setLiveRest(null);
    if (ticker !== null) {
        clearInterval(ticker);
        ticker = null;
    }
}

function startTicking() {
    if (ticker === null) ticker = setInterval(tick, 250);
}

/* The Lock Screen card's −15 / +15 move the rest while the app is away
   (utils/liveActivity.js). The move is taken as soon as the app says the
   card changed or it's back (onLiveCardChanged; locking the phone doesn't
   always make the page hidden), on the page coming back, at a start, and
   always before a rest ends: never on the old time. Only the rest it moved
   (from); a newer rest, started meanwhile, stays as it is. */
const CARD_FRESH_MS = 2000;
let askCard = false;
let askingCard = false;
let askedCardAt = 0;

function takeCardMove() {
    askCard = false;
    askedCardAt = Date.now();
    const taking = takeLiveRestMove();
    if (!taking) { tick(); return; }
    askingCard = true;
    taking.then(function(move) {
        askingCard = false;
        askedCardAt = Date.now();
        if (move && endsAt !== null && Math.abs(move.from - endsAt) < 2) {
            endsAt = move.endsAt;
            totalMs = Math.max(1, move.totalMs);
            write(ENDS_AT_KEY, endsAt);
            write(TOTAL_KEY, totalMs);
            setLiveRest(endsAt, totalMs);
            if (endsAt > Date.now()) remindRestOver();
        }
        tick();
    });
}

function tick() {
    if (endsAt === null) return;
    if (askCard) { takeCardMove(); return; }
    if (askingCard) return;
    // Off (here or on another device): it ends quietly.
    if (!restTimerOn()) {
        clear();
        render();
        return;
    }
    const overFor = Date.now() - endsAt;
    // Ending: the card may have moved it since it was last asked.
    if (overFor >= 0 && Date.now() - askedCardAt > CARD_FRESH_MS) {
        takeCardMove();
        return;
    }
    if (overFor >= 0) {
        clear();
        // Panel back to quick times first: the pop-up is placed above it.
        render();
        // Buzzes only when it ends now, with the app open: one that ran out
        // while it was hidden already buzzed as the phone's notification.
        if (overFor < LATE_POPUP_MS) showPopup(overFor < ON_TIME_MS);
        return;
    }
    render();
}

/* Called once at boot: picks up a rest that was running before a reload or
   a cold start, and catches one that ran out while the app was hidden
   (iOS pauses timers in the background). */
export function initRestTimer() {
    const saved = readNumber(ENDS_AT_KEY);
    if (saved !== null) {
        endsAt = saved;
        totalMs = readNumber(TOTAL_KEY) || Math.max(1, saved - Date.now());
        setLiveRest(endsAt, totalMs);
        askCard = true;
        startTicking();
        tick();
    }
    document.addEventListener("visibilitychange", function() {
        if (document.visibilityState === "visible") {
            askCard = true;
            tick();
        }
    });
    onLiveCardChanged(function() {
        askCard = true;
        tick();
    });
    // A tap on the dimmed tab bar hits its cover (the nav itself, not a tab).
    document.addEventListener("click", function(event) {
        if (ui && !ui.panel.hidden && event.target.id === "bottom-nav") closeRestPanel();
    });
}

/* ---------- Bar button and panel ---------- */

export const STOPWATCH_ICON = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="14" r="7"/>
        <path d="M12 14V10.5"/>
        <path d="M10 3h4"/>
        <path d="M12 3v4"/>
    </svg>`;

/* A countdown ring: a track, and an arc that empties clockwise from the
   top (setRing moves it). r is in a 100×100 box. */
function ringHtml(className, r) {
    const length = 2 * Math.PI * r;
    return `
        <div class="rest-ring ${className}">
            <svg viewBox="0 0 100 100" aria-hidden="true">
                <circle class="rest-ring-track" cx="50" cy="50" r="${r}"/>
                <circle class="rest-ring-arc" cx="50" cy="50" r="${r}"
                        stroke-dasharray="${length}" stroke-dashoffset="0"/>
            </svg>
            <span class="rest-ring-time"></span>
        </div>`;
}

function setRing(ring, fraction, text) {
    if (!ring) return;
    const arc = ring.querySelector(".rest-ring-arc");
    const length = Number(arc.getAttribute("stroke-dasharray"));
    arc.setAttribute("stroke-dashoffset", String(length * (1 - fraction)));
    ring.querySelector(".rest-ring-time").textContent = text;
}

/* Puts the ⏱ button into the bar's middle cell, under the counter (so Prev
   and Next stay symmetric around it), and the panel above the bar. Both go when the page is replaced. */
export function mountRestTimer(navRow, slot) {
    const middle = document.createElement("div");
    middle.className = "rest-timer-middle";
    slot.replaceWith(middle);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "rest-timer-btn";
    button.id = "rest-timer-btn";
    button.innerHTML = `
        <span class="rest-timer-icon">${STOPWATCH_ICON}</span>
        <span class="rest-timer-idle"></span>
        ${ringHtml("rest-ring-small", 40)}`;
    middle.appendChild(button);

    const panel = document.createElement("div");
    panel.className = "rest-timer-panel";
    panel.id = "rest-timer-panel";
    panel.hidden = true;
    navRow.appendChild(panel);

    // While the panel is open the rest of the page is dimmed and can't be
    // used (sets, tab bar); a tap there closes the panel. The bar (Prev,
    // ⏱, Next) stays on top of it.
    const backdrop = document.createElement("div");
    backdrop.className = "rest-timer-backdrop";
    backdrop.id = "rest-timer-backdrop";
    backdrop.hidden = true;
    backdrop.onclick = closeRestPanel;
    navRow.before(backdrop);

    ui = { button, panel, backdrop, navRow, shownState: null };
    button.onclick = function() {
        panel.hidden = !panel.hidden;
        if (!panel.hidden) {
            chosenSeconds = null;
            ui.shownState = null; // a fresh card, from my time
        }
        render();
    };
    render();
}

export function closeRestPanel() {
    if (ui && ui.panel.isConnected) ui.panel.hidden = true;
    render();
}

function render() {
    renderBar();
    placePopup();
}

function renderBar() {
    if (!ui) return;
    if (!ui.button.isConnected) {
        ui = null;
        document.body.classList.remove("rest-timer-open");
        return;
    }
    const resting = isResting();
    const clock = ringClock(secondsLeft());
    const fraction = fractionLeft();
    // Rest timer off in Settings: no ⏱.
    ui.button.hidden = !restTimerOn();
    if (ui.button.hidden && !ui.panel.hidden) ui.panel.hidden = true;
    ui.button.classList.toggle("resting", resting);
    const idle = ui.button.querySelector(".rest-timer-idle");
    const idleText = `Rest ${formatRest(getRestSeconds())}`;
    if (idle.textContent !== idleText) idle.textContent = idleText;
    ui.button.classList.toggle("open", !ui.panel.hidden);
    ui.button.setAttribute("aria-label", resting ? `Rest timer, ${clock} left` : "Rest timer");
    setRing(ui.button.querySelector(".rest-ring"), fraction, resting ? clock : "");
    ui.backdrop.hidden = ui.panel.hidden;
    ui.navRow.classList.toggle("rest-open", !ui.panel.hidden);
    document.body.classList.toggle("rest-timer-open", !ui.panel.hidden);
    if (ui.panel.hidden) return;

    // Rebuilt only when it switches between idle and running (or my time
    // changed); each tick just moves the ring and the time.
    const state = resting ? "running" : `idle-${getRestSeconds()}`;
    if (ui.shownState !== state) {
        ui.shownState = state;
        buildPanel(resting);
    }
    if (resting) {
        setRing(ui.panel.querySelector(".rest-ring"), fraction, clock);
        const length = `Resting · ${formatRest(Math.round(totalMs / 1000))}`;
        const shown = ui.panel.querySelector("#rest-timer-length");
        if (shown.textContent !== length) shown.textContent = length;
    }
}

function buildPanel(resting) {
    const panel = ui.panel;
    if (resting) {
        // The ring with the time left; beside it how long the rest is, and
        // −15s / +15s / Skip.
        panel.innerHTML = `
            <div class="rest-timer-running">
                ${ringHtml("rest-ring-big", 44)}
                <div class="rest-timer-side">
                    <span class="rest-timer-length" id="rest-timer-length"></span>
                    <div class="rest-timer-run-btns">
                        <button type="button" class="rest-timer-step"
                                data-step="-${STEP_SECONDS}" aria-label="15 seconds less">−${STEP_SECONDS}s</button>
                        <button type="button" class="rest-timer-step"
                                data-step="${STEP_SECONDS}" aria-label="15 seconds more">+${STEP_SECONDS}s</button>
                        <button type="button" class="rest-timer-stop">Skip</button>
                    </div>
                </div>
            </div>`;
        panel.querySelectorAll(".rest-timer-step").forEach(step => {
            step.onclick = function() { adjustRest(Number(step.dataset.step)); };
        });
        panel.querySelector(".rest-timer-stop").onclick = stopRest;
        return;
    }
    const mine = getRestSeconds();
    if (chosenSeconds === null) chosenSeconds = mine;
    const chips = QUICK_TIMES.map(s => `
        <button type="button" class="rest-timer-chip" data-seconds="${s}">${formatRest(s)}</button>`).join("");
    panel.innerHTML = `
        <div class="rest-timer-head">
            <span class="rest-timer-label">Rest for</span>
        </div>
        <div class="rest-timer-adjust">
            <button type="button" class="rest-timer-step" id="rest-choose-minus"
                    aria-label="15 seconds less">−${STEP_SECONDS}s</button>
            <span class="rest-timer-value" id="rest-choose-value"></span>
            <button type="button" class="rest-timer-step" id="rest-choose-plus"
                    aria-label="15 seconds more">+${STEP_SECONDS}s</button>
        </div>
        <div class="rest-timer-chips">${chips}</div>
        <button type="button" class="big-btn rest-timer-start" id="rest-timer-start">Start rest &#8250;</button>`;
    // − / + and the quick times set the time; Start rest starts it.
    function showChosen() {
        panel.querySelector("#rest-choose-value").textContent = formatRest(chosenSeconds);
        panel.querySelectorAll(".rest-timer-chip").forEach(chip => {
            chip.classList.toggle("mine", Number(chip.dataset.seconds) === chosenSeconds);
        });
        panel.querySelector("#rest-choose-minus").disabled = chosenSeconds <= MIN_REST_SECONDS;
        panel.querySelector("#rest-choose-plus").disabled = chosenSeconds >= MAX_REST_SECONDS;
    }
    function choose(seconds) {
        chosenSeconds = Math.min(MAX_REST_SECONDS, Math.max(MIN_REST_SECONDS, seconds));
        showChosen();
    }
    panel.querySelector("#rest-choose-minus").onclick = function() { choose(chosenSeconds - STEP_SECONDS); };
    panel.querySelector("#rest-choose-plus").onclick = function() { choose(chosenSeconds + STEP_SECONDS); };
    panel.querySelectorAll(".rest-timer-chip").forEach(chip => {
        chip.onclick = function() { choose(Number(chip.dataset.seconds)); };
    });
    // The card closes: the small ring in the bar shows the rest, and
    // tapping it opens the big one.
    panel.querySelector("#rest-timer-start").onclick = function() {
        panel.hidden = true;
        startRest(chosenSeconds);
    };
    showChosen();
}

/* ---------- "Rest's over" pop-up ----------
   A slim green pill, centred just above the bottom bar; 10 s or a tap
   closes it. Tapped on another page, it also goes back into the workout,
   on the exercise logged last (components/resumeWorkout.js); in the
   workout it only closes, leaving you on the exercise you moved to. (Off
   screen, the phone's notification says it instead.) */

function showPopup(buzz) {
    hidePopup();
    const popup = document.createElement("button");
    popup.type = "button";
    popup.className = "rest-timer-popup";
    popup.id = "rest-timer-popup";
    popup.setAttribute("role", "status");
    const away = !inLiveWorkout() && liveWorkout() !== null;
    popup.setAttribute("aria-label", away ? "Rest's over, next set. Tap to go back to the workout" : "Rest's over, next set. Tap to close");
    popup.innerHTML = `
        ${STOPWATCH_ICON}
        <strong>Rest's over</strong>
        <span class="rest-timer-popup-sub">· next set</span>`;
    popup.onclick = function() {
        hidePopup();
        returnToWorkout();
    };
    document.body.appendChild(popup);
    placePopup();
    // A small buzz with it, as the notification would give off screen.
    if (buzz) doneHaptic();
    popupTimer = setTimeout(hidePopup, POPUP_MS);
    // Follows what is under it while it shows: the panel opening or closing
    // (render places it at once), or another page with other bars.
    popupFollow = setInterval(placePopup, 250);
}

/* Just above whatever sits at the bottom of the screen: the tab bar, or
   in a live workout the Prev / ⏱ / Next bar (and its panel, if open), so
   the pop-up never covers them. */
const POPUP_GAP = 24;

function placePopup() {
    const popup = document.getElementById("rest-timer-popup");
    if (popup) popup.style.bottom = `${popupBottom()}px`;
}

function popupBottom() {
    let top = window.innerHeight;
    // The review's Finish strip counts too (the tab bar is hidden there).
    for (const selector of ["#bottom-nav", "#exercise-nav-row", "#rest-timer-panel", ".summary-finish-footer"]) {
        const el = document.querySelector(selector);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.height > 0) top = Math.min(top, rect.top);
    }
    return window.innerHeight - top + POPUP_GAP;
}

function hidePopup() {
    if (popupTimer !== null) {
        clearTimeout(popupTimer);
        popupTimer = null;
    }
    if (popupFollow !== null) {
        clearInterval(popupFollow);
        popupFollow = null;
    }
    const popup = document.getElementById("rest-timer-popup");
    if (popup) popup.remove();
}
