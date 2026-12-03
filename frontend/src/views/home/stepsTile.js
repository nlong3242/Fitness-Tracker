import { state } from "../../state.js";
import { renderStepsPage } from "../steps.js";
import { formatCount } from "../../utils/format.js";
import { healthAvailable, stepsAsked, askForSteps, recentSteps, loadStepGoals, currentStepGoal } from "../../utils/steps.js";
import { SNEAKER, FLAME } from "./icons.js";

// The Steps tile: today against the goal, and the last 7 days.
const STEP_DAYS = 7;

/* Steps tile: today's count against the goal (saved with the account,
   utils/steps.js), a meter, and under it the current streak: the flame
   and the number, big and clear (rose with a streak, sunk with none; the
   words are in its label for screen readers). The badge: Done once today
   reaches the goal. Tapping it
   opens the Steps page; Connect Health keeps its job. Filled by
   loadSteps() from Apple Health. Sizes are set afterwards: the CSP allows
   no style="" in markup. */
export function stepsTileBody() {
    return `
        <div class="home-tile-body">
            ${SNEAKER}
            <div class="home-tile-value"><span id="home-steps-value">–</span><span class="home-tile-unit" id="home-steps-goal"> / ${shortCount(currentStepGoal())}</span></div>
        </div>
        <div class="home-meter"><div class="home-meter-fill" id="home-steps-fill"></div></div>
        <div class="home-steps-streak" id="home-steps-streak" role="img" hidden>
            ${STREAK_FLAME}
            <span class="home-steps-streak-num" id="home-steps-streak-num" aria-hidden="true">–</span>
        </div>
        <div class="home-tile-note" id="home-steps-note" hidden></div>
        <button class="home-tile-btn" type="button" id="home-steps-connect" hidden>Connect Health</button>
    `;
}

// The tile opens the Steps page; its Connect Health button doesn't.
export function wireStepsTile() {
    const tile = document.getElementById("home-steps-tile");
    tile.onclick = function(e) {
        if (e.target.closest("button")) return;
        renderStepsPage({ from: "home" });
    };
    tile.onkeydown = function(e) {
        if (e.target === tile && e.key === "Enter") renderStepsPage({ from: "home" });
    };
}

/* The tile from Apple Health. In a browser: a note that steps come from
   Health in the iPhone app. In the app before Health was asked: Connect
   Health (Apple's own permission screen, steps only). After: the counts.
   iOS doesn't say if reading was refused (it looks like no steps), so a
   week of nothing gets a note saying so. The last 7 days are read first;
   only a streak running back past them reads further (up to a year, kept
   for the session by utils/steps.js). */
let stepsRequest = 0;
export async function loadSteps() {
    const tile = document.getElementById("home-steps-tile");
    if (!tile) return;
    const streakBox = document.getElementById("home-steps-streak");
    const note = document.getElementById("home-steps-note");
    const connect = document.getElementById("home-steps-connect");
    const badge = document.getElementById("home-steps-badge");
    function show(state, text) {
        // A week of nothing from Health: just the note (a streak of 0 says nothing).
        streakBox.hidden = state !== "counts" || !!text;
        note.hidden = !text;
        note.textContent = text || "";
        connect.hidden = state !== "connect";
        if (state !== "counts") badge.hidden = true;
    }
    const request = ++stepsRequest;
    const current = () => request === stepsRequest && tile.isConnected;
    // The goal: as known at once, then as saved with the account.
    const goalsLoaded = loadStepGoals().catch(function() { return null; });
    goalsLoaded.then(function() {
        if (current()) document.getElementById("home-steps-goal").textContent = ` / ${shortCount(currentStepGoal())}`;
    });
    if (!healthAvailable()) {
        show("note", "From Apple Health, in the iPhone app");
        return;
    }
    if (!stepsAsked()) {
        show("connect");
        connect.onclick = async function() {
            connect.disabled = true;
            try {
                await askForSteps();
            } catch (e) {
                connect.disabled = false;
                return;
            }
            loadSteps();
        };
        return;
    }
    let days, streak;
    try {
        ({ days, streak } = await recentSteps((await goalsLoaded) || [], STEP_DAYS));
    } catch (e) {
        if (current()) show("note", "Couldn't read Apple Health");
        return;
    }
    if (!current()) return;
    drawSteps(days.map(d => d.steps), streak);
    show("counts", days.every(d => d.steps === 0) ? "None from Apple Health" : null);
}

// Today's count, the badge, the meter and the streak.
function drawSteps(days, streak) {
    const goal = currentStepGoal();
    const today = days[days.length - 1];
    document.getElementById("home-steps-value").textContent = formatCount(today);
    document.getElementById("home-steps-goal").textContent = ` / ${shortCount(goal)}`;
    const done = today >= goal;
    const badge = document.getElementById("home-steps-badge");
    badge.className = "home-tile-badge logged";
    badge.textContent = "Done";
    badge.hidden = !done;
    document.getElementById("home-steps-fill").style.width = `${Math.min(100, Math.round((today / goal) * 100))}%`;
    const n = streak.current;
    const box = document.getElementById("home-steps-streak");
    box.classList.toggle("none", n === 0);
    box.setAttribute("aria-label", n === 0 ? "No streak yet"
        : `${n}-day streak${streak.todayDone ? "" : ", today to go"}`);
    document.getElementById("home-steps-streak-num").textContent = String(n);
}

// The streak's flame, sized for the tile.
const STREAK_FLAME = FLAME.replace('class="home-flame"', 'class="home-flame home-steps-streak-flame"');

// "10k" for a round thousand, else "8,500": keeps the goal short beside
// today's count.
function shortCount(n) {
    return n >= 1000 && n % 1000 === 0 ? `${n / 1000}k` : formatCount(n);
}
