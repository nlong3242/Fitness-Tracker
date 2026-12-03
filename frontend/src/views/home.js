import { setActiveTab, clearNavGuard, highlightTab } from "../components/bottomNav.js";
import { fetchOverview, fetchWeek, keptOverview, keptWeek, keptBodyWeightSummary, fetchSessionSets } from "../api.js";
import { state, findWorkout } from "../state.js";
import { startWorkout } from "./activeWorkout.js";
import { liveWorkout } from "../components/liveWorkout.js";
import { resumeLiveWorkout } from "../components/resumeWorkout.js";
import { renderSettingsPage } from "./settings.js";
import { navigateToCalendarDay } from "./calendar.js";
import { viewSessionSummary } from "./summary.js";
import { sessionSummaryRoute } from "../utils/routes.js";
import { getWorkoutStartedAt } from "../session.js";
import { viewWorkout } from "./workoutDetail.js";
import { escapeHtml, formatDayDate, formatLongDate } from "../utils/format.js";
import { setRoute } from "../router.js";
import { todayIso, addDays, daysBetween, mondayIsoOf, thisMondayIso } from "../utils/dates.js";
import { KEYS, readJson, writeJson } from "../utils/storage.js";
import { PLAY, SCALE, GEAR, SPRIG, FLAME, DUMBBELL, TROPHY, CAL_DONE, CHECK } from "./home/icons.js";
import { setCount, duration, workoutName } from "./home/text.js";
import { wireWeightLogging, loadBodyWeight, showBodyWeight } from "./home/weightTile.js";
import { showLatestPr, showLastSession } from "./home/rows.js";
import { stepsTileBody, wireStepsTile, loadSteps } from "./home/stepsTile.js";

/* Home starts on today (the Home tab, opening the app, a new day). Back
   from a page opened on Home (a summary, an exercise's History, the
   Bodyweight page) comes back to the day that was selected instead, even
   after a reload there: the day is kept for this tab's session (cleared
   when the app is closed) and only counts on the day it was picked.
   opts.keepDay: come back to it (backToHome). */
export function renderHomePage(opts) {
    clearNavGuard();
    setRoute("#/home");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <header class="home-top">
            <span class="home-brand"><h1 class="home-title">Tsu2Track</h1>${SPRIG}</span>
            <button type="button" class="home-settings-btn" id="home-settings-btn" aria-label="Settings">${GEAR}</button>
        </header>

        <!-- "Hi, name", and the selected day with Today (faded while on today). -->
        <div class="home-greeting-row">
            <span class="home-greeting" id="home-greeting"></span>
            <span class="home-sel">
                <span class="home-sel-date" id="home-sel-date"></span>
                <button type="button" class="today-btn home-today-btn here" id="home-today-btn">Today</button>
            </span>
        </div>

        <!-- Day strip: scroll sideways through the days; tap one to pick it. -->
        <section class="home-week" aria-label="Week">
            <div class="home-strip" id="home-strip">
                <div class="home-days" id="home-days"></div>
            </div>
            <div class="home-week-foot" id="home-week-foot"></div>
        </section>

        <!-- The selected day: what to start, resume or look back at. -->
        <section class="home-card" id="home-day-card" aria-live="polite"></section>

        <!-- Bodyweight is filled by loadBodyWeight(), Steps by loadSteps(). -->
        <div class="home-tile-row">
            <div class="home-tile tappable" id="home-weight-tile" role="button" tabindex="0" aria-label="Bodyweight history">
                <div class="home-tile-head">
                    <span class="home-tile-title">Bodyweight</span>
                    <span class="home-tile-badge" id="home-weight-badge" hidden></span>
                </div>
                <div class="home-tile-body">
                    ${SCALE}
                    <div class="home-tile-value"><span id="home-weight-value">–</span><input id="home-weight-input" class="home-weight-input" type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" aria-label="Today's weight in kg" hidden><span class="home-tile-unit"> kg</span></div>
                </div>
                <div class="home-tile-trend" id="home-weight-trend" hidden></div>
                <div class="home-tile-note" id="home-weight-note" hidden></div>
                <button class="home-tile-error" type="button" id="home-weight-error" hidden>Not saved — tap to retry</button>
                <div class="home-tile-error static" id="home-weight-range" role="alert" hidden></div>
                <button class="home-tile-btn" type="button" id="home-log-weight-btn">+ Log today</button>
            </div>
            <div class="home-tile tappable" id="home-steps-tile" role="button" tabindex="0" aria-label="Steps">
                <div class="home-tile-head">
                    <span class="home-tile-title">Steps</span>
                    <span class="home-tile-badge" id="home-steps-badge" hidden></span>
                </div>
                ${stepsTileBody()}
            </div>
        </div>

        <!-- Latest PR → that exercise's History tab; Last session → its
             summary. Filled by loadStats(); no › until there's something. -->
        <button type="button" class="home-row none" id="home-pr-row" disabled>
            <span class="home-row-badge">${TROPHY}</span>
            <span class="home-row-text">
                <span class="home-row-label" id="home-pr-label">Latest PR</span>
                <span class="home-row-value" id="home-pr-value">–</span>
            </span>
            <span class="home-chevron" aria-hidden="true">&#8250;</span>
        </button>
        <button type="button" class="home-row none" id="home-last-row" disabled>
            <span class="home-row-badge">${CAL_DONE}</span>
            <span class="home-row-text">
                <span class="home-row-label">Last session</span>
                <span class="home-row-value" id="home-last-value">–</span>
            </span>
            <span class="home-row-stats" id="home-last-stats"></span>
            <span class="home-chevron" aria-hidden="true">&#8250;</span>
        </button>
    `;

    document.getElementById("home-settings-btn").onclick = function() { renderSettingsPage(); };
    showGreeting();
    resetWeek(opts && opts.keepDay ? rememberedDay() : null);
    wireWeek();
    wireDayCard();
    renderWeek();
    scrollToWeek(week.start, "instant");
    // A kept day in another week: fetch that week's days.
    if (week.start !== thisMondayIso()) goToWeek(week.start, selected);
    wireWeightLogging();
    wireStepsTile();
    /* Filled at once with what was last loaded this session, if nothing has
       changed since (api.js keeps answers until a change is sent), then
       refreshed: no "–" on every card each time Home is opened. */
    const today = todayIso();
    const knownStats = keptOverview(thisMondayIso(), today);
    if (knownStats) showStats(knownStats);
    const knownWeight = keptBodyWeightSummary(today);
    if (knownWeight) showBodyWeight(knownWeight);
    loadStats();
    loadBodyWeight();
    loadSteps();
}

// "Hi, <name>" under the title once there's a profile. Exported so the
// set-up page can fill it in as it closes.
function showGreeting() {
    const greeting = document.getElementById("home-greeting");
    if (!greeting) return;
    const name = state.profile && state.profile.name;
    greeting.textContent = name ? `Hi, ${name}` : "";
}

/* --- Day strip ---
   One long run of days, Monday first, to scroll through (renderStrip).
   The selected day shows by the greeting (date + Today); tapping a day
   selects it, and it stays selected while the strip scrolls. The line
   under the strip counts the selected day's week. This week's days come
   with the overview; other weeks are fetched as they come into view or
   are picked. Today: its letter in a
   dark pill. Selected: a ring round the box. Done: green, number kept, a
   tick badge. Planned (still to do): dashed rose. Home always opens on
   today. */
const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
let week = null;            // { start: Monday "YYYY-MM-DD", days: [...] | null while loading }
let selected = null;        // "YYYY-MM-DD"
let thisWeekDays = null;    // this week's days from the overview, reused by Today
let weekStreak = null;      // from the overview; null until it's in
let weekRequest = 0;        // the latest week fetch; older answers are ignored
let overview = null;        // GET /sessions/overview, for today's plan and Next up
let overviewFailed = false; // it didn't come: today's card offers Start a Workout

/* Back on screen with Home open (the app was in the background): a new
   day starts Home over on today; otherwise, after a minute away, its data
   is fetched again in place, keeping the selected day and week. Not while
   a weight is being typed: that would end the typing. */
const REFRESH_AFTER_MS = 60 * 1000;
let hiddenAt = null;
let shownOn = null;     // the day Home was last drawn for

document.addEventListener("visibilitychange", function() {
    if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
    }
    if (!document.getElementById("home-days")) return;
    const awayFor = hiddenAt === null ? 0 : Date.now() - hiddenAt;
    hiddenAt = null;
    const input = document.getElementById("home-weight-input");
    if (input && !input.hidden) return;
    if (todayIso() !== shownOn) renderHomePage();
    else if (awayFor >= REFRESH_AFTER_MS) refreshHome();
});

function refreshHome() {
    loadStats();
    loadBodyWeight();
    loadSteps();
    // Another week on screen: its days too (this week's come with the stats).
    if (week.start !== thisMondayIso()) {
        const start = week.start;
        const request = ++weekRequest;
        fetchWeek(start).then(function(days) {
            if (request !== weekRequest || week.start !== start || !document.getElementById("home-days")) return;
            week.days = days;
            renderWeek();
        }).catch(function() { /* keep what's shown */ });
    }
}

// Back to Home from a page opened on it: the same day selected.
export function backToHome() {
    highlightTab("home");
    document.getElementById("app-scroll").scrollTo(0, 0);
    renderHomePage({ keepDay: true });
}

const DAY_KEY = KEYS.homeDay;

function rememberDay() {
    // Not kept (private mode etc.): Back just starts on today.
    writeJson(DAY_KEY, { day: selected, on: todayIso() }, "session");
}

// The day picked earlier today in this session, or null.
function rememberedDay() {
    const kept = readJson(DAY_KEY, "session");
    return kept && kept.on === todayIso() && /^\d{4}-\d{2}-\d{2}$/.test(kept.day) ? kept.day : null;
}

// day: the day to select (null: today), its week shown.
function resetWeek(day) {
    shownOn = todayIso();
    selected = day || todayIso();
    week = { start: mondayIsoOf(selected), days: null };
    thisWeekDays = null;
    weekStreak = null;
    overview = null;
    overviewFailed = false;
}

/* The strip: a run of days, Monday first, that scrolls freely and comes
   to rest on a day. Seven fill the width. It starts four weeks either
   side of the picked day's week and grows four weeks at a time near an
   end; weeks scrolled into view are fetched once the scroll is at rest. */
const STRIP_GROW = 4;
let stripFrom = null;   // the first Monday drawn
let stripWeeks = 0;     // how many weeks are drawn

function wireWeek() {
    stripFrom = null;
    stripWeeks = 0;
    const daysEl = document.getElementById("home-days");
    daysEl.onclick = function(e) {
        const day = e.target.closest(".home-day");
        if (day) pickDay(day.dataset.date);
    };
    document.getElementById("home-today-btn").onclick = function() {
        pickDay(todayIso(), "smooth");
    };
    let restTimer = null;
    daysEl.addEventListener("scroll", function() {
        growStrip();
        clearTimeout(restTimer);
        restTimer = setTimeout(loadShownWeeks, 150);
    }, { passive: true });
}

/* Picks a day; its week's line and the day's card follow. scroll ("smooth"
   or "instant"): its week brought into view, Monday at the left. Picking
   a day on screen leaves the strip where it is. */
function pickDay(day, scroll) {
    const start = mondayIsoOf(day);
    if (start !== week.start) {
        goToWeek(start, day, scroll);
        return;
    }
    selected = day;
    renderWeek();
    if (scroll) scrollToWeek(start, scroll);
}

async function goToWeek(start, day, scroll) {
    // Already here if it was shown or fetched ahead this session.
    week = { start, days: start === thisMondayIso() ? thisWeekDays : keptWeek(start) || null };
    selected = day;
    renderWeek();
    if (scroll) scrollToWeek(start, scroll);
    if (week.days) {
        loadAround(start);
        return;
    }
    const request = ++weekRequest;
    let days;
    try {
        days = await fetchWeek(start);
    } catch (e) {
        return;   // the boxes stay plain; picking again or Today can try again
    }
    if (request !== weekRequest || week.start !== start || !document.getElementById("home-days")) return;
    if (start === thisMondayIso()) thisWeekDays = days;
    week.days = days;
    renderWeek();
    loadAround(start);
}

/* Weeks fetched ahead (api.js keeps them) and drawn in once they come.
   This week's days come with the overview. */
const loadingWeeks = new Set();
function loadWeeks(starts) {
    for (const other of starts) {
        if (other === thisMondayIso() || loadingWeeks.has(other) || keptWeek(other)) continue;
        loadingWeeks.add(other);
        fetchWeek(other).then(function() { renderStrip(); })
            .catch(function() { /* fetched when picked */ })
            .finally(function() { loadingWeeks.delete(other); });
    }
}

// The weeks either side of the picked one.
function loadAround(start) {
    loadWeeks([addDays(start, -7), addDays(start, 7)]);
}

// The weeks on screen, and one either side, once the scroll is at rest.
function loadShownWeeks() {
    const daysEl = document.getElementById("home-days");
    if (!daysEl || stripFrom === null) return;
    const step = dayStep(daysEl);
    if (!step) return;
    const first = Math.max(0, Math.floor(daysEl.scrollLeft / step));
    const firstWeek = addDays(stripFrom, Math.floor(first / 7) * 7);
    loadWeeks([addDays(firstWeek, -7), firstWeek, addDays(firstWeek, 7), addDays(firstWeek, 14)]);
}

// A day's width and the gap after it.
function dayStep(daysEl) {
    const d = daysEl.children;
    return d.length > 1 ? d[1].offsetLeft - d[0].offsetLeft : 0;
}

function renderWeek() {
    if (!renderStrip()) return;
    const today = todayIso();
    document.getElementById("home-sel-date").textContent = formatDayDate(selected);
    document.getElementById("home-today-btn").classList.toggle("here", selected === today);
    rememberDay();
    renderWeekFoot();
    renderDayCard();
}

/* Draws the strip's days, keeping where it's scrolled to; first making
   sure it reaches two weeks past the picked week each way. False when
   Home isn't on screen. */
function renderStrip() {
    const daysEl = document.getElementById("home-days");
    if (!daysEl || !week) return false;
    if (stripFrom === null) {
        stripFrom = addDays(week.start, -7 * STRIP_GROW);
        stripWeeks = 2 * STRIP_GROW + 1;
    }
    let before = 0;
    while (week.start < addDays(stripFrom, 14)) {
        stripFrom = addDays(stripFrom, -7 * STRIP_GROW);
        stripWeeks += STRIP_GROW;
        before += STRIP_GROW;
    }
    while (week.start > addDays(stripFrom, 7 * (stripWeeks - 3))) stripWeeks += STRIP_GROW;
    drawDays(daysEl, before);
    return true;
}

// Near an end of the strip while scrolling: four more weeks that side.
function growStrip() {
    const daysEl = document.getElementById("home-days");
    if (!daysEl || stripFrom === null) return;
    const weekWidth = dayStep(daysEl) * 7;
    if (!weekWidth) return;
    if (daysEl.scrollLeft < weekWidth) {
        stripFrom = addDays(stripFrom, -7 * STRIP_GROW);
        stripWeeks += STRIP_GROW;
        drawDays(daysEl, STRIP_GROW);
    } else if (daysEl.scrollLeft + daysEl.clientWidth > daysEl.scrollWidth - weekWidth) {
        stripWeeks += STRIP_GROW;
        drawDays(daysEl, 0);
    }
}

// added: weeks put in at the start, so the days on screen stay put.
function drawDays(daysEl, added) {
    const left = daysEl.scrollLeft;
    const today = todayIso();
    let html = "";
    for (let w = 0; w < stripWeeks; w++) {
        const start = addDays(stripFrom, 7 * w);
        html += weekDaysHtml(start, daysOf(start), today);
    }
    daysEl.innerHTML = html;
    daysEl.scrollLeft = left + added * 7 * dayStep(daysEl);
}

// Brings a week into view, its Monday at the left.
function scrollToWeek(start, behavior) {
    const daysEl = document.getElementById("home-days");
    if (!daysEl || stripFrom === null) return;
    const monday = daysEl.children[daysBetween(stripFrom, start)];
    if (monday) daysEl.scrollTo({ left: monday.offsetLeft - daysEl.children[0].offsetLeft, behavior });
}

// A week's days if they're in already, or null.
function daysOf(start) {
    if (start === week.start) return week.days;
    return (start === thisMondayIso() ? thisWeekDays : keptWeek(start)) || null;
}

/* One week's seven days; the picked day's week's are .in-week (the week
   the line under the strip counts). */
function weekDaysHtml(start, days, today) {
    const inWeek = start === week.start;
    return LETTERS.map(function(letter, i) {
        const date = addDays(start, i);
        const info = days ? days[i] : null;
        const done = !!(info && info.done);
        const planned = !done && date >= today && !!(info && info.planned);
        const skipped = !done && !planned && !!info && skippedPlans(info, date, today).length > 0;
        const classes = ["home-day"];
        if (inWeek) classes.push("in-week");
        if (done) classes.push("done");
        if (planned) classes.push("planned");
        if (skipped) classes.push("skipped");
        if (date === today) classes.push("today");
        if (date === selected) classes.push("selected");
        const label = formatLongDate(date) + (date === today ? ", today" : "") + (done ? ", done" : planned ? ", planned" : skipped ? ", skipped" : "");
        return `<button type="button" class="${classes.join(" ")}" data-date="${date}" aria-label="${label}" aria-pressed="${date === selected}">
                <span class="home-day-letter">${letter}</span>
                <span class="home-day-box">${Number(date.slice(8))}${done ? `<span class="home-day-badge">${CHECK}</span>` : ""}</span>
            </button>`;
    }).join("");
}

/* Under the strip: "1 / 3 sessions done this week · 4-week streak" (with
   a flame). The goal is this week's only (a past week may have had
   another), so other weeks just count: "3 sessions done that week".
   Blank while the week loads. */
function renderWeekFoot() {
    const foot = document.getElementById("home-week-foot");
    if (!week.days) { foot.innerHTML = ""; return; }
    const n = week.days.reduce(function(sum, day) { return sum + day.sessions.length; }, 0);
    const isThisWeek = week.start === thisMondayIso();
    const goal = isThisWeek && state.profile && state.profile.weeklyGoal;
    const count = goal ? `${n} / ${goal} ${goal === 1 ? "session" : "sessions"}` : `${n} ${n === 1 ? "session" : "sessions"}`;
    let html = `<span><b>${count}</b> done ${isThisWeek ? "this" : "that"} week</span>`;
    if (weekStreak !== null && weekStreak !== undefined) {
        html += `<span class="home-sep">·</span>${FLAME}` + (weekStreak > 0
            ? `<span><b>${weekStreak}-week</b> streak</span>`
            : "<span>no streak yet</span>");
    }
    foot.innerHTML = html;
}

/* Fills the stat cards. Leaves the "–" placeholders if the request fails or
   the user has already navigated away (the cards are no longer in the DOM). */
async function loadStats() {
    const today = todayIso();
    let data;
    try {
        data = await fetchOverview(thisMondayIso(), today);
    } catch (e) {
        // Offline or the server's down: keep what's shown (a refresh keeps
        // its data); on a first load, let today's card start something.
        if (!overview && document.getElementById("home-days")) {
            overviewFailed = true;
            renderDayCard();
        }
        return;
    }
    showStats(data);
}

function showStats(data) {
    if (!document.getElementById("home-days")) return;
    overviewFailed = false;

    overview = data;
    weekStreak = overview.weekStreak;
    thisWeekDays = overview.weekDays || null;
    // This week on screen takes the fresh days (a refresh may bring new ones).
    if (week.start === thisMondayIso()) week.days = thisWeekDays;
    renderWeek();
    loadAround(thisMondayIso());

    showLatestPr(overview.latestPr || null, backToHome);
    showLastSession(overview.lastSession, overview.lastSessionSets || 0, backToHome);
}

/* --- The selected day's card ---
   One card, the same height whatever it shows, for the day picked in the
   strip. Today: Resume a workout that's open (its details: sets logged,
   when it started); else Start today's plan (the earliest added, linked so
   finishing marks it done; "+N more" opens the day in the calendar; once
   something's finished today its line becomes "✓ Pull Day done earlier"),
   no Start when the workout has no exercises; else what's done today; else
   "Nothing planned today" with Next up and Start a Workout. Another day:
   what was done (one: View Summary; more: a line each), or what's planned
   (View in Calendar), or skipped, or nothing. Skipped follows the
   calendar: a plan marked skipped, or a past day's plan never done.
   A card with a workout to do (in progress or planned) opens that
   workout's overview when tapped outside its buttons (c.opens); done
   days keep their summary buttons, the rest don't open anything. */
function renderDayCard() {
    const el = document.getElementById("home-day-card");
    if (!el) return;
    const today = todayIso();
    const isToday = selected === today;
    const info = week.days ? week.days[daysBetween(week.start, selected)] : null;
    const sessions = info ? info.sessions : [];
    // A past day's plans still to do count as skipped (calendar.js effectiveStatus).
    const plans = info && selected >= today ? info.plans : [];
    const skipped = info ? skippedPlans(info, selected, today) : [];
    const live = isToday ? liveWorkout() : null;
    let c;

    if (live) {
        c = { badge: "In progress", badgeClass: "logged", name: live.name, sub: "In progress", opens: live.id,
            foot: `<button type="button" class="big-btn home-card-btn live" data-action="resume">Resume ${escapeHtml(live.name)}</button>` };
    } else if (!info) {
        // Still loading: nothing to say yet, and Start waits (today may have
        // a plan to link it to). Failed: today can still start something.
        c = { name: "–", sub: "", foot: isToday ? startAnyButton(!overviewFailed && week.start === thisMondayIso()) : "" };
    } else if (isToday && plans.length) {
        c = todayPlanCard(plans, sessions, today);
    } else if (sessions.length === 1) {
        const one = sessions[0];
        c = { badge: "Done", badgeClass: "logged", name: one.workoutName, sub: sessionStats(one),
            foot: `<button type="button" class="big-btn quiet home-card-btn secondary" data-action="summary" ${sessionData(one)}>View Summary</button>` };
    } else if (sessions.length > 1) {
        c = { badge: "Done", badgeClass: "logged", lines: sessions.map(function(one) {
            return `<button type="button" class="home-card-line" data-action="summary" ${sessionData(one)}>
                    <span class="home-card-line-name">${escapeHtml(one.workoutName)}</span>
                    <span class="home-card-stats">${sessionStats(one)}</span><span class="home-chevron">&#8250;</span>
                </button>`;
        }).join("") };
    } else if (skipped.length) {
        // Today can still train: Start a Workout rather than the calendar.
        c = { badge: "Skipped", badgeClass: "skipped", name: skipped[0].workoutName,
            sub: (isToday ? "Skipped for today" : "Not done") + moreLink(skipped.length - 1),
            foot: isToday ? startAnyButton()
                : `<button type="button" class="big-btn quiet home-card-btn secondary" data-action="calendar">View in Calendar</button>` };
    } else if (isToday) {
        const next = overview && overview.nextPlanned;
        const upcoming = next && next.date > today;
        c = { name: "Nothing planned today",
            sub: upcoming ? `Next up: <b>${escapeHtml(workoutName(next.workoutId))}</b> · ${formatDayDate(next.date)}`
                : "Pick a workout, or plan one in the calendar",
            foot: startAnyButton() };
    } else if (plans.length) {
        const plan = plans[0];
        c = { badge: "Planned", badgeClass: "planned", name: plan.workoutName, opens: plan.workoutId,
            sub: exerciseCount(plan.workoutId) + moreLink(plans.length - 1),
            foot: `<button type="button" class="big-btn quiet home-card-btn secondary" data-action="calendar">View in Calendar</button>` };
    } else {
        c = { muted: true, name: selected < today ? "Nothing logged" : "Nothing planned",
            sub: selected < today ? "No workout done this day" : "No workout planned this day" };
    }

    // A workout that's gone (deleted on another device) opens nothing.
    const opens = c.opens != null && findWorkout(c.opens) ? c.opens : null;
    el.className = "home-card" + (c.muted ? " muted" : "") + (opens !== null ? " tappable" : "");
    if (opens !== null) {
        el.dataset.opens = opens;
        el.setAttribute("role", "button");
        el.tabIndex = 0;
        el.setAttribute("aria-label", `${c.name}: open the workout`);
    } else {
        delete el.dataset.opens;
        el.removeAttribute("role");
        el.removeAttribute("tabindex");
        el.removeAttribute("aria-label");
    }
    el.innerHTML = `
        <div class="home-tile-head">
            <span class="home-card-head">${DUMBBELL}<span class="home-tile-title">${cardTitle(selected, today)}</span></span>
            ${c.badge ? `<span class="home-tile-badge ${c.badgeClass}">${c.badge}</span>` : ""}
        </div>
        ${c.lines ? `<div class="home-card-lines">${c.lines}</div>` : `
            <div class="home-card-name">${escapeHtml(c.name)}</div>
            <div class="home-card-sub" id="home-card-sub">${c.sub}</div>`}
        ${c.foot || ""}`;
    if (live) showLiveDetails(live);
}

// A day's skipped plans: marked skipped, plus, on a past day, the ones
// never done.
function skippedPlans(info, date, today) {
    return (date < today ? info.plans : []).concat(info.skipped || []);
}

// Today's plan: Start it, unless the workout has no exercises yet.
function todayPlanCard(plans, sessions, today) {
    // The overview's next plan is today's earliest added, with what Start
    // needs to link to it (a repeat rule's day has no id yet).
    const next = overview && overview.nextPlanned && overview.nextPlanned.date === today ? overview.nextPlanned : null;
    const workoutId = next ? next.workoutId : plans[0].workoutId;
    const name = next ? workoutName(workoutId) : plans[0].workoutName;
    const workout = findWorkout(workoutId);
    const more = moreLink(plans.length - 1);
    let sub;
    if (sessions.length) {
        const last = sessions[sessions.length - 1];
        sub = `<button type="button" class="home-card-done" data-action="summary" ${sessionData(last)}>${CHECK}<span>${escapeHtml(last.workoutName)} done earlier · ${setCount(last.sets)}</span> <span class="home-chevron">&#8250;</span></button>` + more;
    } else {
        const lastDone = next && overview.nextLastDone;
        sub = exerciseCount(workoutId) + (lastDone ? ` · last done ${formatDayDate(lastDone)}` : "") + more;
    }
    const canStart = workout && workout.exerciseCount > 0;
    return { badge: "Planned", badgeClass: "planned", name, sub, opens: workoutId,
        foot: canStart
            ? `<button type="button" class="big-btn home-card-btn" data-action="start" data-workout="${workoutId}">${PLAY}Start ${escapeHtml(name)}</button>`
            : `<button type="button" class="big-btn quiet home-card-btn secondary" data-action="calendar">View in Calendar</button>` };
}

// waiting: shown but not pressable yet (the card keeps its height).
function startAnyButton(waiting) {
    return `<button type="button" class="big-btn home-card-btn" data-action="workouts"${waiting ? " disabled" : ""}>${PLAY}Start a Workout</button>`;
}

// The card's buttons, wired once: the card is redrawn on every change.
function wireDayCard() {
    const el = document.getElementById("home-day-card");
    // Elsewhere on a card with a workout to do: its overview, whose ‹ Home
    // comes back here (on the day shown).
    function openWorkout() {
        const workoutId = Number(el.dataset.opens);
        if (!findWorkout(workoutId)) return;
        viewWorkout(workoutId, { from: "home" });
    }
    el.onkeydown = function(e) {
        if (e.target === el && e.key === "Enter" && el.dataset.opens) openWorkout();
    };
    el.onclick = function(e) {
        const btn = e.target.closest("[data-action]");
        if (!btn) {
            if (el.dataset.opens && !e.target.closest("button, a")) openWorkout();
            return;
        }
        const action = btn.dataset.action;
        if (action === "workouts") setActiveTab("workouts");
        if (action === "calendar") navigateToCalendarDay(selected);
        if (action === "resume") resumeLiveWorkout({ button: btn });
        if (action === "start") {
            const today = todayIso();
            const next = overview && overview.nextPlanned;
            const schedule = next && next.date === today && String(next.workoutId) === btn.dataset.workout ? next : null;
            startWorkout(Number(btn.dataset.workout), {
                button: btn,
                schedule,
                onComplete: function() { setActiveTab("home"); }
            });
        }
        if (action === "summary") {
            const workoutId = Number(btn.dataset.workout);
            const sessionId = Number(btn.dataset.session);
            const date = btn.dataset.date;
            viewSessionSummary(workoutId, sessionId, date, backToHome,
                `${sessionSummaryRoute(workoutId, sessionId, date)}&back=home`);
        }
    };
}

/* An open workout's line: "6 sets logged · started 18 min ago" ("Nothing
   logged yet" before the first set). The sets come from the server, so
   the line fills in a moment after the card. */
async function showLiveDetails(live) {
    const startedAt = getWorkoutStartedAt(live.id);
    const started = startedAt ? ` · started ${agoText(startedAt)}` : "";
    const sub = document.getElementById("home-card-sub");
    if (sub) sub.textContent = "Nothing logged yet" + started;
    if (state.currentSessionId === null) return;
    const sessionId = state.currentSessionId;
    let sets;
    try {
        sets = await fetchSessionSets(sessionId);
    } catch (e) {
        return;
    }
    const now = document.getElementById("home-card-sub");
    if (!now || state.currentSessionId !== sessionId || selected !== todayIso()) return;
    now.textContent = (sets.length ? `${setCount(sets.length)} logged` : "Nothing logged yet") + started;
}

// "just now", "18 min ago", "1 h 5 min ago".
function agoText(ms) {
    const min = Math.max(0, Math.floor((Date.now() - ms) / 60000));
    if (min < 1) return "just now";
    return `${duration(min * 60)} ago`;
}

// "Today" / "Yesterday" / "Tomorrow", else the weekday ("Thursday"); the
// full date is by the greeting.
function cardTitle(yyyyMmDd, todayIso) {
    const days = daysBetween(todayIso, yyyyMmDd);
    if (days === 0) return "Today";
    if (days === -1) return "Yesterday";
    if (days === 1) return "Tomorrow";
    const [y, m, d] = yyyyMmDd.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "long" });
}

// "14 sets · 52 min"; the length only when the session has one.
function sessionStats(one) {
    return setCount(one.sets) + (one.durationSeconds ? ` · ${duration(one.durationSeconds)}` : "");
}

// "5 exercises"; "No exercises yet" for an empty workout.
function exerciseCount(workoutId) {
    const workout = findWorkout(workoutId);
    const n = workout ? workout.exerciseCount : null;
    if (n === null || n === undefined) return "";
    return n === 0 ? "No exercises yet" : `${n} ${n === 1 ? "exercise" : "exercises"}`;
}

// " · +1 more ›", opening the day in the calendar to pick another.
function moreLink(more) {
    return more > 0 ? ` · <button type="button" class="home-card-more" data-action="calendar">+${more} more &#8250;</button>` : "";
}

function sessionData(one) {
    return `data-workout="${one.workoutId}" data-session="${one.sessionId}" data-date="${selected}"`;
}
