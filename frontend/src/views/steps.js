import { clearNavGuard } from "../components/bottomNav.js";
import { setRoute } from "../router.js";
import { backToHome } from "./home.js";
import { state } from "../state.js";
import { openSheet } from "../components/filterSheet.js";
import { drawBarChart } from "../components/barChart.js";
import { alignPinnedHead } from "../utils/pageStrip.js";
import { pixelArt } from "../utils/pixelArt.js";
import {
    dailySteps, goalOn, streaks, weekSoFar, rangeSummary, weeklyAverages, loadStepGoals, setStepGoal,
    healthAvailable, stepsAsked, askForSteps
} from "../utils/steps.js";

/* Steps — opened from the Steps tile on Home or the Steps row in Settings.
   Every count is read on the phone from Apple Health (utils/steps.js) and
   never leaves it; only the daily goal is saved with the account.

   Back, the title and the Overview / Trends switch stay put (layout/
   page.css .pinned-head, with its line); the tab scrolls under them. No
   tab bar (bottom-nav.css .task-flow): Back is the way out.
   - Overview: today against the goal (Edit goal opens the goal sheet),
     this week a box a day with the days at goal and both streaks, then
     the days before today, newest first, 14 more a tap.
   - Trends: 1W / 1M / 3M / 1Y, the daily average, bars (a day each, or a
     week each for 3M / 1Y) with the goal line, and the range's total,
     days at goal and best day.
   In a browser, or before Health is connected, the goal can still be
   changed; the counts give way to the same note / Connect Health as
   Home's tile. */

const RANGES = [
    { key: "1W", days: 7, label: "Last 7 days" },
    { key: "1M", days: 30, label: "Last 30 days" },
    { key: "3M", weeks: 13, label: "Last 3 months" },
    { key: "1Y", weeks: 52, label: "Last 12 months" },
];
const YEAR_DAYS = 365;          // read from Health: the best streak, 1Y, the older days
const RECENT_STEP = 14;         // days added to the list per tap
const GOAL_MIN = 1000, GOAL_MAX = 50000, GOAL_STEP = 500;
const QUICK_GOALS = [6000, 8000, 10000, 12000, 15000];
// Short month names, the same everywhere ("Sept" in some locales).
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

let range = "1M";               // kept while the app is open
let recentShown = RECENT_STEP;  // older days shown, back to 14 on each opening

/* Where Back goes: "home" (Home's tile) or "settings". Every opening says
   which; a redraw (no options) or a reload on the page keeps it. */
const FROM_KEY = "fitness.stepsFrom";
function readFrom() {
    try { return sessionStorage.getItem(FROM_KEY) === "settings" ? "settings" : "home"; } catch (e) { return "home"; }
}
let from = readFrom();

const SNEAKER = pixelArt([
    "....ooo.......",
    "...offo.......",
    "...offfoo.....",
    "..offwfffoo...",
    "..offwfffffoo.",
    ".offfffffffffo",
    "oooooooooooooo",
    "owwwwwwwwwwwwo",
    "oooooooooooooo",
], { o: "#3B2723", f: "#E8B4A4", w: "#FBF5EA" }, "steps-sneaker");

const FLAME = pixelArt([
    "...o....",
    "..ofo...",
    "..offo..",
    ".offfo.o",
    ".offyfoo",
    "offyyffo",
    "ofyyyyfo",
    "offyyffo",
    ".oooooo.",
], { o: "#3B2723", f: "#D29C8B", y: "#F8E0D7" }, "steps-streak-icon");

const TROPHY = pixelArt([
    "..oooooooooo..",
    "ooooffffffoooo",
    "o..offffffo..o",
    "o..offwfffo..o",
    ".o.offwfffo.o.",
    "..ooffffffoo..",
    "....offffo....",
    ".....offo.....",
    ".....offo.....",
    "...oooooooo...",
    "...offffffo...",
    "...oooooooo...",
], { o: "#3B2723", f: "#E8B4A4", w: "#FFFDF8" }, "steps-streak-icon");

const CHECK = `<svg class="steps-check" viewBox="0 0 10 8" aria-hidden="true"><path d="M1 4l3 3 5-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"/></svg>`;

/* What the page draws from: the goals (oldest first, [] = 10,000) and the
   last year of days (today last), or why there are no counts. */
let data = null;
let loadRequest = 0;

/* options.from: "home" or "settings", where it was opened from.
   options.tab: "overview" (the default) or "trends". */
export async function renderStepsPage(options = {}) {
    if (options.from) {
        from = options.from;
        recentShown = RECENT_STEP;
        try { sessionStorage.setItem(FROM_KEY, from); } catch (e) { /* kept for this visit only */ }
    }
    let tab = options.tab === "trends" ? "trends" : "overview";
    clearNavGuard();
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="pinned-head steps-head">
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="steps-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> ${from === "settings" ? "Settings" : "Home"}</button>
        </div>
        <h2 class="page-title">Steps</h2>
        <div class="steps-tabs tab-switch" role="tablist">
            <button type="button" class="tab-switch-btn" data-tab="overview" role="tab">Overview</button>
            <button type="button" class="tab-switch-btn" data-tab="trends" role="tab">Trends</button>
        </div>
        </div>
        <div id="steps-body"></div>
    `;
    alignPinnedHead(container.querySelector(".pinned-head"));
    document.getElementById("app-scroll").scrollTo(0, 0);
    document.getElementById("steps-back-btn").onclick = async function() {
        if (from === "settings") {
            const { renderSettingsPage } = await import("./settings.js");
            renderSettingsPage();
        } else {
            // Opened from Home's tile: back to the day it showed.
            backToHome();
        }
    };

    function showTab(next) {
        tab = next;
        setRoute(tab === "trends" ? "#/steps/trends" : "#/steps");
        for (const b of container.querySelectorAll(".steps-tabs .tab-switch-btn")) {
            const on = b.dataset.tab === tab;
            b.classList.toggle("selected", on);
            b.setAttribute("aria-selected", String(on));
        }
        if (data) drawTab(tab);
    }
    for (const b of container.querySelectorAll(".steps-tabs .tab-switch-btn")) {
        b.onclick = function() {
            if (b.dataset.tab === tab) return;
            document.getElementById("app-scroll").scrollTo(0, 0);
            showTab(b.dataset.tab);
        };
    }
    data = null;
    showTab(tab);
    await load();
    if (document.getElementById("steps-body")) drawTab(tab);
}

// The tab showing now (from the switch).
function currentTab() {
    const on = document.querySelector(".steps-tabs .tab-switch-btn.selected");
    return on ? on.dataset.tab : "overview";
}

/* The goals and, with Health connected, the year of days. Without counts,
   data.note says why ("browser", "connect", "failed"). */
async function load() {
    const request = ++loadRequest;
    const today = localIso(new Date());
    const goalsP = loadStepGoals().catch(() => []);
    let days = null, note = null;
    if (!healthAvailable()) note = "browser";
    else if (!stepsAsked()) note = "connect";
    else {
        try {
            days = await dailySteps(addDays(today, -(YEAR_DAYS - 1)), today);
        } catch (e) {
            note = "failed";
        }
    }
    const goals = await goalsP;
    if (request !== loadRequest) return;
    data = { today, goals: goals || [], days, note };
}

function drawTab(tab) {
    const body = document.getElementById("steps-body");
    if (!body || !data) return;
    if (tab === "trends") drawTrends(body);
    else drawOverview(body);
}

/* --- Overview --- */

function drawOverview(body) {
    const { today, goals, days } = data;
    const goal = goalOn(today, goals);
    const steps = days ? days[days.length - 1].steps : null;
    const none = days && days.every(d => d.steps === 0);
    body.innerHTML = `
        <div class="steps-card steps-today">
            ${SNEAKER}
            <div class="steps-today-count" id="steps-today-count">${steps === null ? "–" : fmt(steps)}</div>
            <div class="steps-muted">of <span id="steps-goal-text">${fmt(goal)}</span> steps today · <button type="button" class="steps-link" id="steps-edit-goal">Edit goal</button></div>
            ${days ? `
            <div class="steps-meter"><div class="steps-meter-fill" id="steps-today-fill"></div></div>
            <div class="steps-muted" id="steps-to-go">${none ? "None from Apple Health" : steps >= goal ? "Goal reached" : `${fmt(goal - steps)} to go`}</div>
            ` : noCountsHtml()}
        </div>
        ${days ? weekCardHtml() + recentHtml() : ""}
    `;
    document.getElementById("steps-edit-goal").onclick = openGoalSheet;
    wireConnect(body);
    if (!days) return;
    document.getElementById("steps-today-fill").style.width = `${pct(steps, goal)}%`;
    for (const fill of body.querySelectorAll(".steps-mini-fill")) fill.style.width = `${fill.dataset.pct}%`;
    const more = document.getElementById("steps-more");
    if (more) {
        more.onclick = function() {
            recentShown = Math.min(days.length - 1, recentShown + RECENT_STEP);
            const scroll = document.getElementById("app-scroll").scrollTop;
            drawOverview(body);
            document.getElementById("app-scroll").scrollTop = scroll;
        };
    }
}

// The note or Connect Health where the counts would be.
function noCountsHtml() {
    if (data.note === "connect") {
        return `<p class="steps-note">Your steps come from Apple Health, read on this phone only.</p>
            <button type="button" class="steps-connect" id="steps-connect">Connect Health</button>`;
    }
    const text = data.note === "failed" ? "Couldn't read Apple Health" : "From Apple Health, in the iPhone app";
    return `<p class="steps-note" id="steps-note">${text}</p>`;
}

function wireConnect(body) {
    const connect = body.querySelector("#steps-connect");
    if (!connect) return;
    connect.onclick = async function() {
        connect.disabled = true;
        try {
            await askForSteps();
        } catch (e) {
            connect.disabled = false;
            return;
        }
        const tab = currentTab();
        await load();
        drawTab(tab);
    };
}

function weekCardHtml() {
    const { today, goals, days } = data;
    const week = weekSoFar(days, goals, today);
    const s = streaks(days, goals, today);
    const cells = week.days.map(function(d, i) {
        const classes = ["steps-wd"];
        if (d.atGoal) classes.push("done");
        if (d.date === today) classes.push("today");
        if (d.future) classes.push("future");
        const label = `${longDate(d.date)}${d.date === today ? ", today" : ""}${d.future ? "" : `, ${fmt(d.steps)} steps${d.atGoal ? ", at goal" : ""}`}`;
        return `<div class="${classes.join(" ")}" role="listitem" aria-label="${label}">
                <span class="steps-wd-letter">${"MTWTFSS"[i]}</span>
                <span class="steps-wd-box">${d.future ? "" : shortCount(d.steps)}${d.atGoal ? `<span class="steps-wd-badge">${CHECK}</span>` : ""}</span>
            </div>`;
    }).join("");
    const days_ = n => `${n}<small>${n === 1 ? "day" : "days"}</small>`;
    return `
        <div class="steps-card steps-week">
            <div class="steps-week-head">
                <span class="steps-label">This week</span>
                <span class="steps-muted" id="steps-week-count">${weekCountText(week)}</span>
            </div>
            <div class="steps-week-days" role="list">${cells}</div>
            <div class="steps-streaks">
                <div class="steps-streak now" id="steps-streak-now">${FLAME}<span>
                    <span class="steps-streak-num">${days_(s.current)}</span>
                    <span class="steps-streak-cap">${s.current > 0 ? "Current streak" : "Start one today"}</span>
                </span></div>
                <div class="steps-streak best" id="steps-streak-best">${TROPHY}<span>
                    <span class="steps-streak-num">${s.best > 0 ? days_(s.best) : "–"}</span>
                    <span class="steps-streak-cap">${s.best > 0 && s.bestEndedOn ? `Best · ${monthName(s.bestEndedOn, today)}` : "Best streak"}</span>
                </span></div>
            </div>
        </div>`;
}

// "6 of 6 days at goal"; on a Monday with today to go, nothing to count yet.
function weekCountText(week) {
    if (week.of === 0) return "Week starts today";
    return `${week.atGoal} of ${week.of} ${week.of === 1 ? "day" : "days"} at goal`;
}

// The days before today, newest first; Show older days for 14 more.
function recentHtml() {
    const { goals, days } = data;
    const before = days.slice(0, -1).reverse();
    const shown = before.slice(0, recentShown);
    const rows = shown.map(function(d) {
        const goal = goalOn(d.date, goals);
        return `<div class="steps-day" data-date="${d.date}">
                <span class="steps-day-date">${rowDate(d.date)}</span>
                <span class="steps-mini${d.steps >= goal ? " hit" : ""}"><span class="steps-mini-fill" data-pct="${pct(d.steps, goal)}"></span></span>
                <span class="steps-day-count">${fmt(d.steps)}</span>
            </div>`;
    }).join("");
    return `
        <div class="section-label">Recent days</div>
        <div class="steps-card steps-days" id="steps-days">
            ${rows}
            ${shown.length < before.length ? `<button type="button" class="steps-more" id="steps-more">Show older days</button>` : ""}
        </div>`;
}

/* --- Trends --- */

function drawTrends(body) {
    body.innerHTML = `
        <div class="steps-card steps-trends">
            <div class="bw-ranges steps-ranges" role="group" aria-label="Range">
                ${RANGES.map(r => `<button type="button" class="bw-range" data-range="${r.key}">${r.key}</button>`).join("")}
            </div>
            <div id="steps-trend"></div>
        </div>
    `;
    for (const btn of body.querySelectorAll(".bw-range")) {
        btn.onclick = function() {
            range = btn.dataset.range;
            drawRange();
        };
    }
    drawRange();
}

function drawRange() {
    for (const btn of document.querySelectorAll(".steps-ranges .bw-range")) {
        btn.classList.toggle("selected", btn.dataset.range === range);
    }
    const el = document.getElementById("steps-trend");
    const { today, goals, days } = data;
    if (!days) {
        el.innerHTML = noCountsHtml();
        wireConnect(el);
        return;
    }
    const r = RANGES.find(x => x.key === range);
    // Days: the last N. Weeks: Monday weeks, this one (so far) last.
    const start = r.days ? addDays(today, -(r.days - 1)) : addDays(mondayOf(today), -(r.weeks - 1) * 7);
    const shown = days.filter(d => d.date >= start);
    const sum = rangeSummary(shown, goals);
    const goal = goalOn(today, goals);

    let bars, labels;
    if (r.days) {
        bars = shown.map(d => ({ value: d.steps, hit: d.steps >= goalOn(d.date, goals), current: d.date === today }));
        labels = r.days === 7
            ? shown.map((d, i) => ({ at: i, text: "MTWTFSS"[(parse(d.date).getDay() + 6) % 7] }))
            : [0, 10, 20].map(i => ({ at: i, text: shortDate(shown[i].date) })).concat({ at: shown.length - 1, text: "Today" });
    } else {
        const weeks = weeklyAverages(shown);
        bars = weeks.map(w => ({
            value: w.average,
            hit: w.average >= goalOn(w.weekStart, goals),
            current: w.weekStart === mondayOf(today)
        }));
        labels = monthLabels(weeks.map(w => w.weekStart), r.weeks > 20 ? 8 : 3);
    }
    el.innerHTML = `
        <div class="steps-avg-row">
            <span>
                <span class="steps-label">Daily average${r.weeks ? " (weekly avg)" : ""}</span>
                <span class="steps-avg" id="steps-avg">${fmt(Math.round(sum.average))}<span class="steps-unit">steps</span></span>
            </span>
            <span class="steps-muted steps-range-label">${r.label}</span>
        </div>
        <div class="steps-chart" id="steps-chart"></div>
        <div class="steps-stats">
            <span><small>Total</small><b id="steps-total">${sum.total >= 1e6 ? `${(sum.total / 1e6).toFixed(2)}M` : fmt(sum.total)}</b></span>
            <span><small>Days at goal</small><b id="steps-at-goal">${sum.atGoal} <span class="steps-of">of ${sum.of}</span></b></span>
            <span><small>Best day</small><b id="steps-best-day">${sum.best && sum.best.steps > 0 ? fmt(sum.best.steps) : "–"}</b>${sum.best && sum.best.steps > 0 ? `<small>${shortDate(sum.best.date)}</small>` : ""}</span>
        </div>
    `;
    drawBarChart(document.getElementById("steps-chart"), {
        bars, labels, goal,
        goalLabel: `${shortCount(goal)} goal`,
        dense: bars.length > 40,
        label: `Steps, ${r.label.toLowerCase()}: ${fmt(Math.round(sum.average))} a day on average`
    });
}

/* A label under the week whose Monday starts a new month, each at least
   `gap` bars after the one before ("Sep", "Oct"...). */
function monthLabels(weekStarts, gap) {
    const out = [];
    weekStarts.forEach(function(iso, i) {
        const month = iso.slice(0, 7);
        const before = i > 0 ? weekStarts[i - 1].slice(0, 7) : null;
        if (i > 0 && month === before) return;
        if (out.length && i - out[out.length - 1].at < gap) return;
        // The first week belongs to the month it ends in when that's next.
        const end = addDays(iso, 6);
        const text = MONTHS[parse(i === 0 && end.slice(0, 7) !== month ? end : iso).getMonth()];
        out.push({ at: i, text });
    });
    return out;
}

/* --- The goal sheet --- */

function openGoalSheet() {
    const start = goalOn(data.today, data.goals);
    let value = start;
    let saving = false;
    openSheet({
        label: "Daily goal",
        className: "steps-goal-sheet",
        html: `
            <div class="sheet-head"><h2 class="sheet-title">Daily goal</h2></div>
            <p class="steps-sheet-sub">Steps a day. Counts from today; past days keep their goal.</p>
            <div class="steps-goal-step">
                <button type="button" class="steps-goal-btn" id="steps-goal-minus" aria-label="500 fewer">−</button>
                <span class="steps-goal-value" id="steps-goal-value" aria-live="polite"></span>
                <button type="button" class="steps-goal-btn" id="steps-goal-plus" aria-label="500 more">+</button>
            </div>
            <div class="steps-goal-picks" id="steps-goal-picks">
                ${QUICK_GOALS.map(n => `<button type="button" class="filter-pill steps-goal-pick" data-steps="${n}">${fmt(n)}</button>`).join("")}
            </div>
            <p class="steps-goal-status" id="steps-goal-status" role="status"></p>
            <button type="button" class="big-btn steps-goal-save" id="steps-goal-save">Save goal</button>`,
        fill: function(backdrop, close) {
            const q = sel => backdrop.querySelector(sel);
            const status = q("#steps-goal-status");
            function draw() {
                q("#steps-goal-value").textContent = fmt(value);
                q("#steps-goal-minus").disabled = value <= GOAL_MIN;
                q("#steps-goal-plus").disabled = value >= GOAL_MAX;
                for (const pick of backdrop.querySelectorAll(".steps-goal-pick")) {
                    pick.classList.toggle("selected", Number(pick.dataset.steps) === value);
                }
            }
            function set(n) {
                value = Math.min(GOAL_MAX, Math.max(GOAL_MIN, n));
                status.textContent = "";
                draw();
            }
            q("#steps-goal-minus").onclick = function() { set(value - GOAL_STEP); };
            q("#steps-goal-plus").onclick = function() { set(value + GOAL_STEP); };
            for (const pick of backdrop.querySelectorAll(".steps-goal-pick")) {
                pick.onclick = function() { set(Number(pick.dataset.steps)); };
            }
            const save = q("#steps-goal-save");
            save.onclick = async function() {
                if (saving) return;
                if (value === start) { close(); return; }
                saving = true;
                save.disabled = true;
                status.textContent = "";
                const today = localIso(new Date());
                try {
                    // Saved, and put in the goals Home and Settings share.
                    const profile = await setStepGoal(value, today);
                    if (state.profile && profile && profile.stepGoal !== undefined) state.profile.stepGoal = profile.stepGoal;
                } catch (e) {
                    saving = false;
                    save.disabled = false;
                    status.textContent = "Couldn't save the goal. Check your connection and try again.";
                    return;
                }
                close();
                // The goals with the new one (counting from today): the page redrawn.
                const goals = await loadStepGoals();
                if (!data || !document.getElementById("steps-body")) return;
                data.goals = goals;
                const scroll = document.getElementById("app-scroll").scrollTop;
                drawTab(currentTab());
                document.getElementById("app-scroll").scrollTop = scroll;
            };
            draw();
        }
    });
}

/* --- Helpers --- */

function fmt(n) {
    return Math.round(n).toLocaleString("en-NZ");
}

// 0–100: how far n is towards goal.
function pct(n, goal) {
    return Math.min(100, Math.round((n / goal) * 1000) / 10);
}

// "8.4k", "11.2k", "10k", "950".
function shortCount(n) {
    if (n < 1000) return String(Math.round(n));
    return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
}

function localIso(d) {
    return d.toLocaleDateString("en-CA"); // YYYY-MM-DD in local time
}

function parse(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
}

function addDays(iso, n) {
    const d = parse(iso);
    d.setDate(d.getDate() + n);
    return localIso(d);
}

function mondayOf(iso) {
    const d = parse(iso);
    return addDays(iso, -((d.getDay() + 6) % 7));
}

// "Sat 28 Nov"
function rowDate(iso) {
    const d = parse(iso);
    return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// "Saturday 28 November"
function longDate(iso) {
    return parse(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

// "1 Nov"
function shortDate(iso) {
    const d = parse(iso);
    return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// "October", or "October 2025" when that isn't this year.
function monthName(iso, today) {
    const opts = { month: "long" };
    if (iso.slice(0, 4) !== today.slice(0, 4)) opts.year = "numeric";
    return parse(iso).toLocaleDateString("en-GB", opts);
}
