/* Steps: daily counts from Apple Health and what's worked out from them
   (the goal each day, streaks, the week, a range's totals), shared by
   Home's Steps tile, the Steps page and Settings. Views import Health
   through this module only.

   Steps stay on the phone: they're read from Health each time (kept in
   memory for the session) and nothing about them goes to the server. Only
   the daily goal is saved with the account, with its history: a change
   counts from its day on, and past days keep the goal they had.

   Days are local "YYYY-MM-DD" strings throughout; a list of days is
   [{ date, steps }], oldest first.

   Reading:
     dailySteps(fromIso, toIso)        every day in the range, today last
   Pure (no Health, no server):
     goalOn(dateIso, goals)            that day's goal
     streaks(days, goals, todayIso)    { current, best, bestEndedOn, todayDone }
     weekSoFar(days, goals, todayIso)  this week's Mon–Sun, for the This week card
     rangeSummary(days, goals)         { total, average, atGoal, of, best }
     weeklyAverages(days)              [{ weekStart, average }], Monday weeks
   The goal (from the server, cached for the session):
     loadStepGoals({ fresh })          the goal history; fresh: true refetches
     currentStepGoal()                 today's goal from what's loaded, at once
     refreshStepGoals()                loadStepGoals({ fresh: true })
     setStepGoal(steps, fromIso)       saves a new goal and updates the cache
   After saving through api.js saveStepGoal() directly, call
   refreshStepGoals() (or use setStepGoal, which does both), so Home, the
   page and Settings all see the new goal. */

import { fetchStepGoals, saveStepGoal } from "../api.js";
import { getToken } from "../auth.js";
import { healthAvailable, stepsAsked, askForSteps, dailyStepTotals } from "./health.js";

export { healthAvailable, stepsAsked, askForSteps };

export const DEFAULT_STEP_GOAL = 10000;
// The longest range read at once (Best streak and Trends' 1Y look back a year).
export const MAX_STEP_DAYS = 365;

// --- Days ---

function pad(n) {
    return String(n).padStart(2, "0");
}

// The local "YYYY-MM-DD" of a Date.
export function isoOf(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayIso() {
    return isoOf(new Date());
}

function dateOf(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
}

// iso moved by n days (by the calendar, so a clock change doesn't matter).
export function addDays(iso, n) {
    const d = dateOf(iso);
    return isoOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

// The Monday of iso's week.
export function mondayOf(iso) {
    const d = dateOf(iso);
    return addDays(iso, -((d.getDay() + 6) % 7));
}

// Days from a to b (b later is positive), whole days whatever the clocks did.
function daysBetween(a, b) {
    return Math.round((dateOf(b) - dateOf(a)) / 86400000);
}

// --- Reading from Health ---

// Days before today, as read this session. Today's count is never kept.
const counted = new Map();

/* Every day from fromIso to toIso (both "YYYY-MM-DD", included), oldest
   first, today last when the range reaches it: [{ date, steps }], 0 for a
   day with none. A range past today stops at today. Days already read this
   session aren't read again (today always is); what's missing is read in
   one Health call per year at most. Rejects when Health can't be read. */
export async function dailySteps(fromIso, toIso) {
    const today = todayIso();
    const last = toIso > today ? today : toIso;
    if (fromIso > last) return [];
    let missingFrom = null, missingTo = null;
    for (let d = fromIso; d <= last; d = addDays(d, 1)) {
        if (d === today || !counted.has(d)) {
            if (missingFrom === null) missingFrom = d;
            missingTo = d;
        }
    }
    const read = new Map();
    for (let from = missingFrom; from !== null && from <= missingTo; from = addDays(from, MAX_STEP_DAYS)) {
        let to = addDays(from, MAX_STEP_DAYS - 1);
        if (to > missingTo) to = missingTo;
        const totals = await dailyStepTotals(from, to);
        totals.forEach((n, i) => read.set(addDays(from, i), n));
    }
    // Kept only for days already over when read (a day read while it was
    // today can still grow).
    for (const [d, n] of read) if (d < today) counted.set(d, n);
    const days = [];
    for (let d = fromIso; d <= last; d = addDays(d, 1)) {
        days.push({ date: d, steps: read.has(d) ? read.get(d) : (counted.get(d) || 0) });
    }
    return days;
}

// --- The goal on a day ---

/* The goal on dateIso, from the goal history [{ from, steps }] (oldest
   first, as the server sends it): the last change made on or before that
   day; 10,000 before any change (or with none). */
export function goalOn(dateIso, goals) {
    let goal = DEFAULT_STEP_GOAL;
    for (const g of goals || []) {
        if (g.from <= dateIso) goal = g.steps;
        else break;
    }
    return goal;
}

function atGoal(day, goals) {
    return day.steps > 0 && day.steps >= goalOn(day.date, goals);
}

/* Days in a row at or over each day's own goal (so raising the goal
   doesn't break a run, nor lowering it make one).
   current: the run ending today once today's reached, else the run ending
     yesterday (still going: today isn't over), 0 when yesterday missed too.
   best: the longest run in `days` (pass a year for "Best"), at least
     current; bestEndedOn: the last day of it ("YYYY-MM-DD"; the latest of
     equal runs), null when there's none.
   todayDone: today's count has reached today's goal.
   A day missing from `days` counts as none; days after todayIso are left out. */
export function streaks(days, goals, todayIso) {
    const byDate = new Map();
    for (const d of days || []) if (d.date <= todayIso) byDate.set(d.date, d.steps);
    const reached = date => byDate.has(date) && atGoal({ date, steps: byDate.get(date) }, goals);
    const todayDone = reached(todayIso);

    let current = 0;
    for (let d = todayDone ? todayIso : addDays(todayIso, -1); reached(d); d = addDays(d, -1)) current++;

    let best = 0, bestEndedOn = null, run = 0, prev = null;
    const dates = [...byDate.keys()].sort();
    for (const date of dates) {
        if (!reached(date)) { run = 0; prev = date; continue; }
        run = prev !== null && run > 0 && daysBetween(prev, date) === 1 ? run + 1 : 1;
        prev = date;
        if (run >= best) { best = run; bestEndedOn = date; }
    }
    return { current, best, bestEndedOn, todayDone };
}

/* The last `count` days (today last) and the current streak, for Home's
   tile and the Settings row: the short read first, and up to a year only
   when the run reaches back to its first day. Rejects like dailySteps. */
export async function recentSteps(goals, count = 7) {
    const today = todayIso();
    const days = await dailySteps(addDays(today, -(count - 1)), today);
    let streak = streaks(days, goals, today);
    const past = streak.todayDone ? streak.current - 1 : streak.current;
    if (past >= count - 1) {
        const year = await dailySteps(addDays(today, -(MAX_STEP_DAYS - 1)), today);
        streak = streaks(year, goals, today);
    }
    return { days, streak };
}

/* This week, Monday to Sunday, for the This week card.
   days: [{ date, steps, atGoal, future }] ×7 (days to come: future, 0 steps);
   atGoal: the days at their goal so far; of: the days so far, today counted
   once it's reached ("6 of 6 days at goal"). */
export function weekSoFar(days, goals, todayIso) {
    const byDate = new Map((days || []).map(d => [d.date, d.steps]));
    const monday = mondayOf(todayIso);
    const week = [];
    let reachedCount = 0, of = 0;
    for (let i = 0; i < 7; i++) {
        const date = addDays(monday, i);
        const future = date > todayIso;
        const steps = future ? 0 : (byDate.get(date) || 0);
        const hit = !future && atGoal({ date, steps }, goals);
        if (hit) reachedCount++;
        if (date < todayIso || (date === todayIso && hit)) of++;
        week.push({ date, steps, atGoal: hit, future });
    }
    return { days: week, atGoal: reachedCount, of };
}

/* A range's figures, for Trends: total steps, the daily average (rounded,
   over every day given), the days at their goal of the days given, and the
   best day { date, steps } (the latest of equal days; null when no day has
   any). */
export function rangeSummary(days, goals) {
    const list = days || [];
    let total = 0, reachedCount = 0, best = null;
    for (const d of list) {
        total += d.steps;
        if (atGoal(d, goals)) reachedCount++;
        if (d.steps > 0 && (!best || d.steps >= best.steps)) best = { date: d.date, steps: d.steps };
    }
    return {
        total,
        average: list.length ? Math.round(total / list.length) : 0,
        atGoal: reachedCount,
        of: list.length,
        best
    };
}

/* A bar a week for Trends' 3M / 1Y: [{ weekStart, average }], oldest first,
   weekStart the Monday ("YYYY-MM-DD"), average the rounded daily average of
   the week's days that are in `days` (so this week's is of its days so far,
   and a range starting mid-week averages only its own days). */
export function weeklyAverages(days) {
    const weeks = new Map();
    for (const d of days || []) {
        const start = mondayOf(d.date);
        const w = weeks.get(start) || { total: 0, count: 0 };
        w.total += d.steps;
        w.count++;
        weeks.set(start, w);
    }
    return [...weeks.keys()].sort().map(weekStart => {
        const w = weeks.get(weekStart);
        return { weekStart, average: Math.round(w.total / w.count) };
    });
}

// --- The goal, saved with the account ---

let goalsCache = null;      // [{ from, steps }] once loaded
let goalsToken = null;      // whose they are (a log-out and log-in refetches)
let goalsLoading = null;

function cacheFor(token) {
    return goalsToken === token ? goalsCache : null;
}

/* The goal history [{ from, steps }], oldest first, loaded once a session
   and shared; { fresh: true } fetches it again. When it can't be had (no
   such endpoint on an older server, offline), what's known is kept, or []
   (10,000 always); never rejects. */
export async function loadStepGoals({ fresh = false } = {}) {
    const token = getToken();
    const known = cacheFor(token);
    if (known && !fresh) return known;
    if (!goalsLoading || fresh) {
        const loading = (async () => {
            try {
                const goals = await fetchStepGoals();
                const list = Array.isArray(goals)
                    ? goals.filter(g => g && typeof g.from === "string" && Number(g.steps) > 0)
                        .map(g => ({ from: g.from, steps: Number(g.steps) }))
                        .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
                    : [];
                if (getToken() === token) {
                    goalsCache = list;
                    goalsToken = token;
                }
                return list;
            } catch (e) {
                return cacheFor(token) || [];
            } finally {
                if (goalsLoading === loading) goalsLoading = null;
            }
        })();
        goalsLoading = loading;
    }
    return goalsLoading;
}

export function refreshStepGoals() {
    return loadStepGoals({ fresh: true });
}

// Today's goal from what's loaded (10,000 before it is), at once.
export function currentStepGoal() {
    return goalOn(todayIso(), cacheFor(getToken()) || []);
}

/* Saves a new daily goal counting from fromIso (today) through api.js,
   then puts it in the cache at once (a change the same day replaces that
   day's) and refetches. Rejects when the save fails (cache unchanged).
   Answers the profile, as saveStepGoal does. */
export async function setStepGoal(steps, fromIso) {
    const profile = await saveStepGoal(steps, fromIso);
    const token = getToken();
    const list = (cacheFor(token) || []).filter(g => g.from !== fromIso);
    list.push({ from: fromIso, steps });
    list.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
    goalsCache = list;
    goalsToken = token;
    refreshStepGoals();
    return profile;
}
