import { clearNavGuard, setActiveTab } from "../components/bottomNav.js";
import {
    showScheduleModal,
    showRescheduleModal,
    showConfirmModal
} from "../components/modals.js";
import { renderCreateWorkoutPage } from "./workouts.js";
import { startWorkout, discardOpenWorkout } from "./activeWorkout.js";
import { liveWorkout } from "../components/liveWorkout.js";
import { viewSessionSummary } from "./summary.js";
import { viewWorkout } from "./workoutDetail.js";
import { escapeHtml } from "../utils/format.js";
import { createMoreButton } from "../components/actionMenu.js";
import {
    fetchWorkouts,
    fetchSchedulesInRange,
    fetchSchedulesByDate,
    createSchedule,
    saveRepeatDay,
    updateSchedule,
    deleteSchedule,
    deleteSession,
    fetchSessionSets
} from "../api.js";
import { state, findWorkout } from "../state.js";
import { setRoute } from "../router.js";

/* state.workouts is loaded once at startup; exerciseCount goes stale
   whenever the user links or unlinks an exercise elsewhere. Refresh
   on every entry into the calendar so the Start gate (which depends
   on exerciseCount) reflects the current backend state. */
async function refreshWorkoutsCache() {
    try { state.workouts = await fetchWorkouts(); }
    catch (e) { /* keep the stale cache rather than blanking the UI */ }
}

/* The refresh runs alongside drawing rather than before it, so the page
   shows at once; what uses the list (names on the grid, the day's Start)
   waits for it together with its own request. Never rejects. */
let workoutsFresh = Promise.resolve();
function refreshWorkouts() {
    workoutsFresh = refreshWorkoutsCache();
}

// navigateToCalendarDay is switching to the tab to show a day, not the month.
let dayComing = false;

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

let viewYear;
let viewMonth;
/* The day picked on the month (its plans show under the grid); null:
   none (another month than today's, until one is tapped). */
let selectedIso = null;
// Which page is up, so an action on a plan redraws the same one.
let onDayPage = false;

/* renderToken invalidates in-flight fetches whose paint would land on a
   view the user has already navigated away from. Every render bumps it;
   each fetch captures the value at call time and bails on mismatch. */
let renderToken = 0;

export async function renderCalendarPage() {
    clearNavGuard();
    if (viewYear === undefined) {
        const today = new Date();
        viewYear = today.getFullYear();
        viewMonth = today.getMonth();
        selectedIso = isoDate(today);
    }
    if (dayComing) return;
    refreshWorkouts();
    renderMonth();
}

/* External callers (e.g., workoutDetail's Schedule button) use this to
   jump straight to a day's detail. Aligns viewYear/viewMonth so the
   bottom-nav tap on Calendar lands on the right month grid.
   renderCalendarPage (kicked off by setActiveTab) skips its month paint
   (dayComing), so the month never shows for a moment before the day. */
export async function navigateToCalendarDay(iso) {
    const [y, m] = iso.split("-").map(Number);
    viewYear = y;
    viewMonth = m - 1;
    selectedIso = iso;
    refreshWorkouts();
    dayComing = true;
    try { await setActiveTab("calendar"); }
    finally { dayComing = false; }
    renderDayDetail(iso);
}

// Open the calendar on a given month (month is 0-based), e.g. on reload.
export async function navigateToCalendarMonth(year, month) {
    viewYear = year;
    viewMonth = month;
    await setActiveTab("calendar");
}

async function renderMonth() {
    const myToken = ++renderToken;
    onDayPage = false;
    setRoute(`#/calendar/${viewYear}-${String(viewMonth + 1).padStart(2, "0")}`);
    const container = document.getElementById("app-content");
    const todayIso = isoDate(new Date());
    const days = buildMonthGrid(viewYear, viewMonth);
    const monthLabel = new Date(viewYear, viewMonth, 1)
        .toLocaleDateString("en-US", { month: "long", year: "numeric" });
    // The picked day only while it's in this month.
    if (selectedIso && !days.some(d => d.inMonth && d.iso === selectedIso)) selectedIso = null;

    /* Shell renders first so the user sees structure immediately. Dots
       get mounted into existing cells once the fetch resolves — no full
       re-render, no flash. */
    container.innerHTML = `
        <div class="calendar-page">
            <div class="calendar-error-banner" id="cal-error" hidden></div>

            <div class="tab-head">
                <h1 class="tab-title">Calendar</h1>
                <button type="button" class="today-btn calendar-today-btn" id="cal-today">Today</button>
            </div>

            <div class="calendar-card">
                <div class="calendar-header">
                    <button type="button" class="calendar-nav-btn" id="cal-prev" data-nav="back" aria-label="Previous month">‹</button>
                    <h2 class="calendar-month-label" data-page-title>${escapeHtml(monthLabel)}</h2>
                    <button type="button" class="calendar-nav-btn" id="cal-next" aria-label="Next month">›</button>
                </div>
                <div class="calendar-weekdays">
                    ${WEEKDAY_LABELS.map(d => `<div aria-label="${d}">${d[0]}</div>`).join("")}
                </div>
                <div class="calendar-grid">
                    ${days.map(d => renderCellShell(d, todayIso)).join("")}
                </div>
            </div>

            <div class="calendar-legend">
                <span class="legend-item"><span class="legend-dot status-planned"></span>Planned</span>
                <span class="legend-item"><span class="legend-dot status-completed"></span>Done</span>
                <span class="legend-item"><span class="legend-dot status-skipped"></span>Skipped</span>
                <span class="legend-item"><span class="legend-dot status-planned repeat"></span>Repeats</span>
            </div>

            <div id="cal-agenda"></div>
        </div>
    `;

    document.getElementById("cal-prev").onclick = function() { stepMonth(-1); renderMonth(); };
    document.getElementById("cal-next").onclick = function() { stepMonth(1); renderMonth(); };
    // Today fades while it would change nothing: this month, today picked
    // (or nothing picked yet).
    const todayBtn = document.getElementById("cal-today");
    const markToday = () => {
        const thisMonth = viewYear === new Date().getFullYear() && viewMonth === new Date().getMonth();
        todayBtn.classList.toggle("here", thisMonth && (!selectedIso || selectedIso === todayIso));
    };
    markToday();
    todayBtn.onclick = function() {
        const t = new Date();
        viewYear = t.getFullYear();
        viewMonth = t.getMonth();
        selectedIso = isoDate(t);
        renderMonth();
    };

    // A day: picked, its plans under the grid. One from the month before
    // or after opens that month with it picked.
    document.querySelector(".calendar-grid").onclick = function(e) {
        const cell = e.target.closest(".calendar-cell");
        if (!cell) return;
        const iso = cell.dataset.date;
        selectedIso = iso;
        if (cell.classList.contains("other-month")) {
            const [y, m] = iso.split("-").map(Number);
            viewYear = y;
            viewMonth = m - 1;
            renderMonth();
            return;
        }
        container.querySelectorAll(".calendar-cell.selected").forEach(c => c.classList.remove("selected"));
        cell.classList.add("selected");
        markToday();
        renderAgenda(iso);
    };

    renderAgenda(selectedIso);

    try {
        const [schedules] = await Promise.all([fetchSchedulesInRange(days[0].iso, days[days.length - 1].iso), workoutsFresh]);
        if (myToken !== renderToken) return;
        mountSchedulesIntoGrid(container, schedules);
    } catch (e) {
        if (myToken !== renderToken) return;
        showErrorBanner("Couldn't load schedules. Check your connection and try again.");
    }
}

/* The picked day's plans under the grid: a label, a card of rows (Start
   and a ⋮ each), + Plan a workout. Nothing picked: a hint. */
let agendaToken = 0;
async function renderAgenda(iso) {
    const el = document.getElementById("cal-agenda");
    if (!el) return;
    const myToken = ++agendaToken;
    if (!iso) {
        el.innerHTML = `<p class="calendar-hint">Tap a day to see its plans.</p>`;
        return;
    }
    const todayIso = isoDate(new Date());
    const day = dateOf(iso);
    const label = day.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    el.innerHTML = `
        <div class="section-label">${iso === todayIso ? "Today · " : ""}${escapeHtml(label)}</div>
        <div class="day-detail-schedules" id="day-schedules"></div>
        ${iso < todayIso ? "" : `<button type="button" class="day-detail-add-cta" id="day-add">+ Plan a workout</button>`}`;
    const add = document.getElementById("day-add");
    if (add) add.onclick = function() { openScheduleModal(iso); };
    await fillSchedules(iso, () => myToken === agendaToken && el.isConnected);
}

function mountSchedulesIntoGrid(container, schedules) {
    const todayIso = isoDate(new Date());
    const byDate = new Map();
    for (const s of schedules) {
        if (!byDate.has(s.date)) byDate.set(s.date, []);
        byDate.get(s.date).push(s);
    }

    const MAX_VISIBLE = 4;
    container.querySelectorAll(".calendar-cell").forEach(function(cell) {
        const daySchedules = byDate.get(cell.dataset.date) || [];
        if (daySchedules.length === 0) return;

        cell.classList.add("has-schedules");
        const dotsEl = cell.querySelector(".schedule-dots");
        const visible = daySchedules.slice(0, MAX_VISIBLE);
        const overflow = daySchedules.length - visible.length;
        dotsEl.innerHTML = visible.map(function(s) {
            const name = workoutNameById(s.workoutId);
            const display = effectiveStatus(s, todayIso).toLowerCase();
            // Hollow: planned by a repeat rule rather than for this day alone.
            const repeat = display === "planned" && s.repeatDate != null ? " repeat" : "";
            return `<div class="schedule-dot status-${display}${repeat}" title="${escapeHtml(name)}"></div>`;
        }).join("") + (overflow > 0 ? `<span class="schedule-overflow">+${overflow}</span>` : "");
    });
}

/* Display-only rule: a PLANNED schedule whose date is in the past is
   shown as SKIPPED (user didn't do it on time). The DB row keeps its
   PLANNED status — this is purely how we render. Once stats or
   reporting need a canonical value the backend can promote this. */
function effectiveStatus(schedule, todayIso) {
    if (schedule.status === "PLANNED" && schedule.date < todayIso) {
        return "SKIPPED";
    }
    return schedule.status;
}

function stepMonth(delta) {
    const d = new Date(viewYear, viewMonth + delta, 1);
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
}

/* 6-row x 7-col grid (42 cells), Monday-start. Always 42 cells so grid
   height is stable when navigating months. */
function buildMonthGrid(year, month) {
    const first = new Date(year, month, 1);
    const mondayOffset = (first.getDay() + 6) % 7;
    const start = new Date(year, month, 1 - mondayOffset);

    const days = [];
    for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        days.push({
            date: d,
            iso: isoDate(d),
            inMonth: d.getMonth() === month
        });
    }
    return days;
}

function renderCellShell(day, todayIso) {
    const classes = ["calendar-cell"];
    if (!day.inMonth) classes.push("other-month");
    if (day.iso === todayIso) classes.push("today");
    if (day.inMonth && day.iso === selectedIso) classes.push("selected");
    return `
        <div class="${classes.join(" ")}" data-date="${day.iso}">
            <div class="calendar-day-num">${day.date.getDate()}</div>
            <div class="schedule-dots"></div>
        </div>
    `;
}

function dateOf(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
}

function isoDate(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function workoutNameById(workoutId) {
    const w = state.workouts.find(function(w) { return w.id === workoutId; });
    return w ? w.name : "(unknown workout)";
}

function workoutExerciseCount(workoutId) {
    const w = state.workouts.find(function(w) { return w.id === workoutId; });
    return w ? w.exerciseCount : 0;
}

async function renderDayDetail(iso) {
    const myToken = ++renderToken;
    onDayPage = true;
    setRoute(`#/calendar/${iso}`);
    const container = document.getElementById("app-content");
    const todayIso = isoDate(new Date());
    const isToday = iso === todayIso;
    const isPast = iso < todayIso;
    const day = dateOf(iso);
    const monthLabel = new Date(viewYear, viewMonth, 1)
        .toLocaleDateString("en-US", { month: "long", year: "numeric" });

    /* Shell renders immediately; schedules list mounts after fetch. */
    container.innerHTML = `
        <div class="day-detail-page">
            <div class="calendar-error-banner" id="cal-error" hidden></div>

            <div class="page-actions page-top task-flow">
                <button type="button" class="back-link" id="day-back"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> ${escapeHtml(monthLabel)}</button>
            </div>

            <h2 class="page-title day-detail-date">${day.toLocaleDateString("en-GB", { weekday: "long", day: "numeric" })}</h2>
            <div class="day-detail-sub">${isToday ? `<span class="day-detail-today-tag">Today</span>` : ""}${day.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</div>

            <div class="day-detail-schedules" id="day-schedules"></div>

            ${isPast ? "" : `<button type="button" class="day-detail-add-cta" id="day-add">+ Plan a workout</button>`}
        </div>
    `;

    document.getElementById("day-back").onclick = function() {
        selectedIso = iso;
        renderMonth();
    };
    if (!isPast) {
        document.getElementById("day-add").onclick = function() { openScheduleModal(iso); };
    }

    await fillSchedules(iso, () => myToken === renderToken);
}

/* A day's plans into #day-schedules, by status: Planned, Done, Skipped,
   a card of rows each. current(): still the page that asked. */
async function fillSchedules(iso, current) {
    const todayIso = isoDate(new Date());
    let schedules;
    try {
        [schedules] = await Promise.all([fetchSchedulesByDate(iso), workoutsFresh]);
    } catch (e) {
        if (!current()) return;
        showErrorBanner("Couldn't load this day's schedules.");
        return;
    }
    if (!current()) return;
    schedules = await labelSessions(schedules);
    if (!current()) return;

    const listEl = document.getElementById("day-schedules");
    if (!listEl) return;
    if (schedules.length === 0) {
        listEl.innerHTML = `<p class="day-detail-empty">Nothing planned${iso < todayIso ? "" : " yet"}.</p>`;
        return;
    }
    // A later day's plans can't be started yet (renderScheduleRow): say
    // so once, above them, so a plan without Start doesn't look broken.
    const futurePlan = iso > todayIso && schedules.some(s => effectiveStatus(s, todayIso) === "PLANNED");
    const groups = [["PLANNED", "Planned"], ["COMPLETED", "Done"], ["SKIPPED", "Skipped"]]
        .map(([status, label]) => [label, schedules.map((s, i) => [s, i]).filter(([s]) => effectiveStatus(s, todayIso) === status)])
        .filter(([, rows]) => rows.length > 0);
    // Under the month: one card (its label says the day; the bars the
    // status), in the same order. The day page: a section each.
    const shown = onDayPage ? groups : [[null, groups.flatMap(([, rows]) => rows)]];
    listEl.innerHTML = (futurePlan ? `<p class="day-detail-note">Future scheduled workouts can't be started.</p>` : "")
        + shown.map(([label, rows]) => `
            ${label ? `<div class="section-label">${label} <span class="section-count">${rows.length}</span></div>` : ""}
            <div class="schedule-card">${rows.map(([s, i]) => renderScheduleRow(s, i, todayIso)).join("")}</div>`).join("");
    wireScheduleRowActions(listEl, schedules, iso, todayIso);
}

/* Every COMPLETED row linked to a session gets "Session N · M sets": N
   counts that workout's sessions on the day in session order (so a
   workout done twice reads Session 1, Session 2) and a repeated workout's rows are listed in
   that order. PLANNED/SKIPPED rows have no session and stay unlabelled.
   Returns the (re-ordered) list. */
async function labelSessions(schedules) {
    const byWorkout = new Map();
    for (const s of schedules) {
        if (s.status !== "COMPLETED" || s.sessionId == null) continue;
        if (!byWorkout.has(s.workoutId)) byWorkout.set(s.workoutId, []);
        byWorkout.get(s.workoutId).push(s);
    }
    const groups = [...byWorkout.values()];
    if (groups.length === 0) return schedules;

    await Promise.all(groups.flat().map(async function(s) {
        try { s._setCount = (await fetchSessionSets(s.sessionId)).length; }
        catch (e) { s._setCount = null; } // label still shows the session number
    }));
    for (const group of groups) {
        group.sort((a, b) => a.sessionId - b.sessionId);
        group.forEach(function(s, i) {
            const sets = s._setCount == null ? ""
                : ` · ${s._setCount} ${s._setCount === 1 ? "set" : "sets"}`;
            s._sessionLabel = `Session ${i + 1}${sets}`;
        });
    }
    // Keep the day's order, but list each group's rows in session order,
    // at the position of the group's first row.
    const ordered = [];
    const placed = new Set();
    for (const s of schedules) {
        const group = groups.find(g => g.includes(s));
        if (!group) { ordered.push(s); continue; }
        if (placed.has(group)) continue;
        placed.add(group);
        ordered.push(...group);
    }
    return ordered;
}

function renderScheduleRow(s, index, todayIso) {
    const displayStatus = effectiveStatus(s, todayIso);
    /* Start additionally requires the workout to have at least one
       exercise — same rule as workoutDetail's Start button. Prevents
       landing on an empty preview page with nothing to do. And the day
       must have come: a workout is always saved on the day it's done, so
       starting a later day's plan would log it on the wrong day (and
       tick that later day off). Reschedule it to today to do it early. */
    const hasExercises = workoutExerciseCount(s.workoutId) > 0;
    const isStartable = displayStatus === "PLANNED" && hasExercises && s.date <= todayIso;
    /* Row body is clickable in two cases, dispatched via data-click-target:
       - COMPLETED + sessionId → opens that session's summary.
       - PLANNED / SKIPPED today → opens the workout's page (a path
         forward when Start is missing because it has no exercises yet).
         Not on another day: the workout page has its own Start, which
         would do a later (or missed) day's plan today, the very thing
         the missing Start above prevents.
       COMPLETED rows without a sessionId are pre-link historical rows and
       silently stay non-clickable. */
    const clickTarget = (displayStatus === "COMPLETED" && s.sessionId != null) ? "summary"
        : (displayStatus === "PLANNED" || displayStatus === "SKIPPED") && s.date === todayIso ? "workout"
        : null;
    const statusLower = displayStatus.toLowerCase();
    const name = workoutNameById(s.workoutId);
    const count = workoutExerciseCount(s.workoutId);
    const sub = s._sessionLabel
        || (displayStatus === "PLANNED" ? `${count} ${count === 1 ? "exercise" : "exercises"}` : "");
    const live = isStartable && isLiveWorkout(s.workoutId);
    // Start like the Workouts tab's (pink, ›); Done / Skipped as a word.
    const right = isStartable
        ? `<button type="button" class="big-btn schedule-start${live ? " live" : ""}" data-action="start"><svg class="play-glyph" viewBox="0 0 10 12" aria-hidden="true"><path d="M0 0v12l10-6z"/></svg>${live ? "Resume" : "Start"}</button>`
        : displayStatus === "PLANNED" ? "" : `<span class="schedule-status status-${statusLower}">${displayStatus === "COMPLETED" ? "Done" : "Skipped"}</span>`;
    return `
        <div class="schedule-row status-${statusLower}${clickTarget ? " clickable" : ""}" data-schedule-index="${index}"${clickTarget ? ` data-click-target="${clickTarget}"` : ""}>
            <span class="schedule-bar" aria-hidden="true"></span>
            <div class="schedule-row-text">
                <span class="schedule-row-name">${escapeHtml(name)}${s.repeatDate != null ? ` <span class="schedule-row-repeat" title="Repeating plan" aria-label="Repeating plan">&#8635;</span>` : ""}</span>
                ${sub ? `<span class="schedule-row-sub">${escapeHtml(sub)}</span>` : ""}
                ${s.notes ? `<p class="schedule-notes">${escapeHtml(s.notes)}</p>` : ""}
            </div>
            ${right}
        </div>
    `;
}

// The workout open right now (sets logged or not, as Home counts it).
function isLiveWorkout(workoutId) {
    const live = liveWorkout();
    return live !== null && live.id === workoutId;
}

/* Taps on a row (open its summary or workout) and its Start go through
   one listener; each row gets its ⋮: Reschedule, Skip, Delete, as they
   apply. */
function wireScheduleRowActions(listEl, schedules, dayIso, todayIso) {
    listEl.querySelectorAll(".schedule-row").forEach(function(row) {
        const schedule = schedules[Number(row.dataset.scheduleIndex)];
        const status = effectiveStatus(schedule, todayIso);
        const items = [];
        /* Reschedule: not a workout that already happened. Delete: every
           saved row (a COMPLETED one also removes its finished session);
           a repeat rule's unsaved day has nothing to delete, Skip it. */
        if (status !== "COMPLETED") items.push({ label: "Reschedule", action: "reschedule", onSelect: () => rescheduleSchedule(schedule, dayIso) });
        if (status === "PLANNED") items.push({ label: "Skip", action: "skip", onSelect: () => skipSchedule(schedule, dayIso) });
        // In progress (its Start says Resume): Discard, as in the workout itself.
        if (row.querySelector(".schedule-start.live")) {
            items.push({ label: "Discard workout", action: "discard", danger: true, onSelect: async () => {
                if (await discardOpenWorkout()) redraw(dayIso);
            } });
        }
        if (schedule.id !== null) items.push({ label: "Delete", action: "delete", danger: true, onSelect: () => deleteScheduleAction(schedule, dayIso) });
        if (items.length === 0) return;
        const more = createMoreButton(`Options for ${workoutNameById(schedule.workoutId)}`, () => items);
        more.classList.add("plain");
        more.dataset.actions = items.map(i => i.action).join(" ");
        row.appendChild(more);
    });

    listEl.onclick = function(e) {
        const row = e.target.closest(".schedule-row");
        if (!row) return;
        // By position: a repeat rule's unsaved day has no id yet.
        const schedule = schedules[Number(row.dataset.scheduleIndex)];
        if (!schedule) return;

        const start = e.target.closest('[data-action="start"]');
        if (start) {
            startFromSchedule(schedule, dayIso, start);
            return;
        }

        if (!row.classList.contains("clickable")) return;
        const target = row.dataset.clickTarget;
        if (target === "summary") openSessionSummaryFromSchedule(schedule, dayIso);
        else if (target === "workout") openWorkoutDetailFromSchedule(schedule);
    };
}

// After a change: the same page again, on that day.
function redraw(iso) {
    if (onDayPage) {
        renderDayDetail(iso);
        return;
    }
    const [y, m] = iso.split("-").map(Number);
    viewYear = y;
    viewMonth = m - 1;
    selectedIso = iso;
    renderMonth();
}

function openSessionSummaryFromSchedule(schedule, dayIso) {
    if (!findWorkout(schedule.workoutId)) {
        showErrorBanner("Couldn't find this workout — it may have been deleted.");
        return;
    }
    const wasDayPage = onDayPage;
    viewSessionSummary(schedule.workoutId, schedule.sessionId, schedule.date, async function() {
        selectedIso = dayIso;
        dayComing = wasDayPage;
        try { await setActiveTab("calendar"); }
        finally { dayComing = false; }
        if (wasDayPage) renderDayDetail(dayIso);
    }, `#/calendar/${dayIso}/sessions/${schedule.sessionId}?workout=${schedule.workoutId}`);
}

/* Cross-tab navigation: setActiveTab first so the bottom-nav highlights
   the Workouts tab (otherwise Calendar stays highlighted while the user
   is looking at workoutDetail). viewWorkout immediately overrides the
   default workouts-list paint, same trick navigateToCalendarDay uses. */
async function openWorkoutDetailFromSchedule(schedule) {
    if (!findWorkout(schedule.workoutId)) {
        showErrorBanner("Couldn't find this workout — it may have been deleted.");
        return;
    }
    await setActiveTab("workouts");
    viewWorkout(schedule.workoutId);
}

function startFromSchedule(schedule, dayIso, btn) {
    if (dayIso > isoDate(new Date())) return; // a later day: Start is greyed out (renderScheduleRow)
    if (!findWorkout(schedule.workoutId)) {
        showErrorBanner("Couldn't find this workout — it may have been deleted.");
        return;
    }
    startWorkout(schedule.workoutId, {
        button: btn,
        schedule: schedule,
        onComplete: async function() {
            const wasDayPage = onDayPage;
            selectedIso = dayIso;
            dayComing = wasDayPage;
            try { await setActiveTab("calendar"); }
            finally { dayComing = false; }
            if (wasDayPage) renderDayDetail(dayIso);
        }
    });
}

/* The id to act on. A repeat rule's unsaved day is saved first, and keeps the
   id so that trying again after a failed action doesn't save it twice. */
async function savedScheduleId(schedule) {
    if (schedule.id === null) schedule.id = await saveRepeatDay(schedule);
    return schedule.id;
}

async function skipSchedule(schedule, dayIso) {
    const name = workoutNameById(schedule.workoutId);
    const confirmed = await showConfirmModal(
        `Skip "${name}" on this day?`,
        "Skip"
    );
    if (!confirmed) return;
    try {
        const resp = await updateSchedule(await savedScheduleId(schedule), { status: "SKIPPED" });
        if (!resp.ok) {
            showErrorBanner("Couldn't mark this as skipped. Please try again.");
            return;
        }
    } catch (e) {
        showErrorBanner("Couldn't reach the server.");
        return;
    }
    redraw(dayIso);
}

async function deleteScheduleAction(schedule, dayIso) {
    const name = workoutNameById(schedule.workoutId)
        + (schedule._sessionLabel ? ` (${schedule._sessionLabel})` : "");
    /* COMPLETED rows linked to a session delete the workout history too;
       everything else (PLANNED, SKIPPED, pre-link COMPLETED rows) only
       removes the calendar entry. */
    const deletesSession = schedule.status === "COMPLETED" && schedule.sessionId != null;
    const confirmed = await showConfirmModal(
        deletesSession
            ? `Delete "${name}" and its finished session from this day? Its sets are removed permanently.`
            : `Delete the scheduled "${name}" for this day?`,
        "Delete"
    );
    if (!confirmed) return;
    try {
        if (deletesSession) {
            // The server undoes the calendar entry with the session (a
            // repeating plan's day back to planned, any other entry gone),
            // so there's nothing more to delete here.
            const sessionResp = await deleteSession(schedule.sessionId);
            if (!sessionResp.ok) {
                showErrorBanner("Couldn't delete this session. Please try again.");
                return;
            }
            redraw(dayIso);
            return;
        }
        const resp = await deleteSchedule(schedule.id);
        // 404: already gone (deleted on another device, say): that's done too.
        if (!resp.ok && resp.status !== 404) {
            showErrorBanner("Couldn't delete this schedule. Please try again.");
            return;
        }
    } catch (e) {
        showErrorBanner("Couldn't reach the server.");
        return;
    }
    redraw(dayIso);
}

async function rescheduleSchedule(schedule) {
    const todayIso = isoDate(new Date());
    const result = await showRescheduleModal({
        currentIso: schedule.date,
        todayIso: todayIso,
        workoutName: findWorkout(schedule.workoutId)?.name,
        onSave: async function(newDate) {
            /* If the schedule was explicitly SKIPPED, treat reschedule as
               an implicit un-skip → flip back to PLANNED with the new date.
               Past-PLANNED schedules are PLANNED in the DB (only display
               flips to SKIPPED), so this branch only fires for genuine
               user-skipped rows. COMPLETED and PLANNED rows keep their
               status. */
            const body = (schedule.status === "SKIPPED")
                ? { date: newDate, status: "PLANNED" }
                : { date: newDate };
            return updateSchedule(await savedScheduleId(schedule), body);
        }
    });

    if (!result) return;

    const newDate = result.schedule.date;
    const [y, m] = newDate.split("-").map(Number);
    viewYear = y;
    viewMonth = m - 1;
    redraw(newDate);
}

async function openScheduleModal(iso, openOptions) {
    const preselectWorkoutId = openOptions && openOptions.preselectWorkoutId
        ? openOptions.preselectWorkoutId
        : null;

    const result = await showScheduleModal({
        iso: iso,
        workouts: state.workouts,
        preselectWorkoutId: preselectWorkoutId,
        onSave: function(data) { return createSchedule(data); }
    });

    if (!result) return;

    if (result.action === "create-new-workout") {
        /* See "tab flash" notes: setActiveTab → renderCalendarPage paints
           never reach the screen because the .then runs before the next
           browser paint. */
        const wasDayPage = onDayPage;
        async function returnToScheduleModal(reopenOpts) {
            selectedIso = iso;
            dayComing = wasDayPage;
            try { await setActiveTab("calendar"); }
            finally { dayComing = false; }
            if (wasDayPage) renderDayDetail(iso);
            openScheduleModal(iso, reopenOpts);
        }

        await setActiveTab("workouts");
        renderCreateWorkoutPage(undefined, {
            onBack: function() { returnToScheduleModal(undefined); },
            onCreated: function(newWorkout) {
                returnToScheduleModal({ preselectWorkoutId: newWorkout.id });
            }
        });
        return;
    }

    if (result.action === "save") {
        redraw(iso);
    }
}

function showErrorBanner(message) {
    const banner = document.getElementById("cal-error");
    if (!banner) return;
    banner.innerHTML = `
        <span class="cal-error-msg">${escapeHtml(message)}</span>
        <button class="cal-error-dismiss" aria-label="Dismiss">×</button>
    `;
    banner.hidden = false;
    banner.querySelector(".cal-error-dismiss").onclick = function() {
        banner.hidden = true;
        banner.innerHTML = "";
    };
}
