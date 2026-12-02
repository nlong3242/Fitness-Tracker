import { findWorkout, state, clearCurrentSession } from "../state.js";
import {
    fetchSessionExercises,
    fetchSessionSets,
    fetchLastSets,
    fetchLastDone,
    fetchPreviousTotals,
    fetchSession,
    deleteSession,
    addSessionExercises
} from "../api.js";
import { deltaSpan, formatDecimal, formatDuration, formatMetres, formatSessionDate, formatShortDate, escapeHtml } from "../utils/format.js";
import { STOPWATCH_ICON } from "../components/restTimer.js";
import { logColumns } from "../config.js";
import { showExerciseReadOnlyModal, showConfirmModal, showNoticeModal } from "../components/modals.js";
import { createMoreButton } from "../components/actionMenu.js";
import { createNotesPanel } from "../components/notesPanel.js";
import { clearNavGuard } from "../components/bottomNav.js";
import { viewWorkout } from "./workoutDetail.js";
import { setRoute } from "../router.js";
import { alignPageStrips, alignPinnedHead } from "../utils/pageStrip.js";
import { editPastSession } from "./editSession.js";
import { renderMultiSelectExercisePicker } from "./exercisePicker.js";

/* route: where the summary was opened from, as a hash route (router.js);
   defaults to the workout's past sessions. One with done=1 is the summary
   right after Finish (justFinished below), e.g. reloaded. */
export async function viewSessionSummary(workoutId, sessionId, sessionDate, onBack, route) {
    clearNavGuard();
    const workout = findWorkout(workoutId);
    setRoute(route || sessionSummaryRoute(workoutId, sessionId, sessionDate));

    // The session's exercises (as logged) with their sets, both at once.
    async function load() {
        const [snapshotExercises, sets] = await Promise.all([
            fetchSessionExercises(sessionId), fetchSessionSets(sessionId)]);
        const setsByExerciseId = new Map();
        for (const set of sets) {
            if (!setsByExerciseId.has(set.exerciseId)) {
                setsByExerciseId.set(set.exerciseId, []);
            }
            setsByExerciseId.get(set.exerciseId).push(set);
        }
        for (const snapshot of snapshotExercises) {
            snapshot.id = snapshot.exerciseId;
            snapshot.sets = setsByExerciseId.get(snapshot.exerciseId) || [];
        }
        return snapshotExercises;
    }

    const back = onBack || function() { viewWorkout(workoutId); };
    await renderWorkoutSummary(workout, sessionId, sessionDate, {
        load: load,
        onBack: back,
        justFinished: /[?&]done=1(&|$)/.test(route || ""),
        // Back from editing it: this summary again, opened the same way.
        reopen: function() { return viewSessionSummary(workoutId, sessionId, sessionDate, onBack, route); }
    });
}

/* A summary set table's columns (the set's logColumns): heading, value,
   and the change from last time's set. */
const SUMMARY_COLUMNS = {
    weight: {
        header: `Weight <span class="stat-unit">(kg)</span>`,
        // Weight & time's is optional: "–" for a bodyweight hold.
        value: s => s.logType === "WEIGHT_TIME" && !s.weight ? "–" : s.weight,
        delta: (s, p) => s.logType === "WEIGHT_TIME" && (!s.weight || !p.weight) ? ""
            : deltaSpan(s.weight - p.weight, formatDecimal)
    },
    reps: {
        header: "Reps",
        value: s => s.reps,
        delta: (s, p) => deltaSpan(s.reps - p.reps)
    },
    // Reps in reserve: "–" when not recorded; not compared with last time.
    rir: {
        header: "RIR",
        value: s => s.rir ?? "–",
        delta: () => ""
    },
    km: {
        header: `Distance <span class="stat-unit">(km)</span>`,
        value: s => s.distanceKm != null ? formatDecimal(s.distanceKm) : "–",
        delta: (s, p) => s.distanceKm != null && p.distanceKm != null
            ? deltaSpan(s.distanceKm - p.distanceKm, formatDecimal) : ""
    },
    metres: {
        header: `Distance <span class="stat-unit">(m)</span>`,
        value: s => formatMetres(s.distanceKm),
        delta: (s, p) => p.distanceKm != null
            ? deltaSpan(Math.round((s.distanceKm - p.distanceKm) * 100000) / 100, formatDecimal) : ""
    },
    // A carry's time is optional: "–" without one.
    time: {
        header: "Time",
        value: s => s.durationSeconds != null ? formatDuration(s.durationSeconds) : "–",
        delta: (s, p) => s.durationSeconds != null && p.durationSeconds != null
            ? deltaSpan(s.durationSeconds - p.durationSeconds, formatDuration) : ""
    }
};

/* One set's row; "-" in each column when there's no set (one side of a
   unilateral pair). Last time's set is compared only if it was logged the
   same way: "last time" follows the exercise's type now, and an older
   session may have been logged as another. */
function setRowHtml(label, columns, set, prev) {
    const comparable = set && prev && (prev.logType || "WEIGHT_REPS") === (set.logType || "WEIGHT_REPS");
    const cells = columns.map(col => set
        ? `<div class="summary-set-cell">${SUMMARY_COLUMNS[col].value(set)}${comparable ? SUMMARY_COLUMNS[col].delta(set, prev) : ""}</div>`
        : `<div class="summary-set-cell summary-set-empty">-</div>`).join("");
    return `
        <div class="summary-set-row" data-cols="${columns.length}">
            <div class="summary-set-num"><span>${label}</span></div>
            ${cells}
        </div>
    `;
}

export function sessionSummaryRoute(workoutId, sessionId, sessionDate) {
    return `#/workouts/${workoutId}/sessions/${sessionId}?date=${sessionDate}`;
}

/* options: { onBack, load?, target?, mode?, onFinish?, backLabel?, headingPrefix?,
              onExerciseClick?, reopen?, justFinished? }
   - load(): the exercises with their sets, fetched while the page's frame
     already shows (else workout.exercises is used); throws if it fails
   - justFinished: the summary right after Finish. Still part of the
     workout, so no tab bar (bottom-nav.css .task-flow)
   - target: element to write into (defaults to #app-content)
   - onExerciseClick(exercise): the live review's box tap (back to that
     exercise). Without it, a finished summary's box opens it for editing
     (editSession.js), and reopen() is where its Back / Next return
     (default: this summary, reloaded)
   - mode: "final" (default) or "preview" — preview adds a Finish button and
     skips the previous-totals fetch (no completed session to compare against)
   - onFinish: required when mode is "preview"
   - headingPrefix: text before workout name (default none)
   - onExerciseClick(exercise): when provided, each summary exercise card
     becomes clickable and calls this with the exercise reference instead
     of opening the read-only modal */
export async function renderWorkoutSummary(workout, sessionId, sessionDate, options) {
    const opts = options || {};
    const onBack = opts.onBack;
    const target = opts.target || document.getElementById("app-content");
    const mode = opts.mode || "final";
    const onFinish = opts.onFinish;
    const onExerciseClick = opts.onExerciseClick;
    const backLabel = opts.backLabel || "Back";
    const headingPrefix = opts.headingPrefix ? `${opts.headingPrefix} ` : "";

    if (mode === "final") clearNavGuard();

    /* Drawn at once: Back, title, date and the stat boxes (blank until the
       sets are in, when the session is loaded here). Everything else is
       asked for together and filled in one go: the old page doesn't stay
       up while requests run one after another, and cards don't arrive one
       by one. */
    const exercisesReady = opts.load ? opts.load() : Promise.resolve(workout.exercises);
    // Last time's totals and the stopwatch's length; failing just leaves them out.
    const extrasReady = mode === "final" && sessionId !== null
        ? Promise.all([fetchPreviousTotals(workout.id, sessionId), fetchSession(sessionId).catch(() => null)])
            .then(async ([prevResponse, session]) => ({
                prev: prevResponse.ok ? await prevResponse.json() : null,
                session
            }))
            .catch(() => null)
        : Promise.resolve(null);

    const formattedDate = sessionDate ? formatSessionDate(sessionDate) : "";
    const known = opts.load ? null : totalsOf(workout.exercises);

    // Fixed at the bottom, in reach wherever the review is scrolled: the
    // picker's pink Add bar, on a solid strip the page scrolls under.
    const actionsHtml = mode === "preview"
        ? `
            <div class="summary-finish-footer page-strip">
                <div class="summary-finish-bar">
                    <button class="big-btn floating" id="summary-finish-btn">Finish Workout</button>
                </div>
            </div>
        `
        : "";

    // "‹ Back" on top, like every page's (the live workout's preview: only
    // with an onBack).
    const topBackHtml = mode === "preview"
        ? (onBack ? `<button type="button" class="back-link" id="summary-top-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Back</button>` : "")
        : `<div class="page-actions page-top task-flow"><button type="button" class="back-link" id="summary-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> ${backLabel}</button></div>`;

    const statBox = (label, key) => `
            <div class="stat-box">
                <div class="stat-label">${label}</div>
                <div class="stat-value" data-stat="${key}">${known ? statText(key, known[key]) : "–"}</div>
            </div>`;

    // Back, the name, the date and the four boxes stay put on a page of its
    // own (layout/page.css .pinned-head); the exercises scroll under them.
    const pin = target.id === "app-content";
    target.innerHTML = `
        <div class="${pin ? "pinned-head summary-pinned" : "summary-head"}">
        ${topBackHtml}
        <div class="summary-title-row">
            <h2 class="page-title summary-title">${headingPrefix}${escapeHtml(workout.name)}</h2>
        </div>
        ${formattedDate ? `
            <div class="summary-date-row">
                <div class="summary-date">${formattedDate}</div>
            </div>` : ""}
        <div class="summary-stats">
            ${statBox("Exercises", "exercises")}
            ${statBox("Sets", "sets")}
            ${statBox("Reps", "reps")}
            ${statBox("Volume", "volume")}
        </div>
        </div>
        <div class="summary-vs" id="summary-vs" hidden></div>
        <div id="summary-exercises"></div>
        ${actionsHtml}
    `;
    const heading = target.querySelector(".page-title");
    if (pin) alignPinnedHead(target.querySelector(".pinned-head"));

    if (mode === "preview") {
        alignPageStrips();
        target.querySelector("#summary-finish-btn").onclick = onFinish;
        const topBack = target.querySelector("#summary-top-back-btn");
        if (topBack) topBack.onclick = onBack;
    } else {
        target.querySelector("#summary-back-btn").onclick = onBack;
        // A finished session: a ⋮ by the name with Add exercise (picked,
        // then its editing page opens on the first of them) and Delete
        // (asks first, then goes where Back goes).
        if (sessionId !== null) {
            const reopenSummary = opts.reopen || function() {
                return viewSessionSummary(workout.id, sessionId, sessionDate, onBack);
            };
            const addExercises = async function() {
                let have;
                try {
                    have = await exercisesReady;
                } catch (e) {
                    have = [];
                }
                renderMultiSelectExercisePicker({
                    title: `Add to ${workout.name} - ${formatShortDate(sessionDate)}`,
                    excludedIds: have.map(e => e.id),
                    confirmLabel: n => n === 1 ? "Add 1 exercise" : `Add ${n} exercises`,
                    onCancel: reopenSummary,
                    onConfirm: async function(selected) {
                        try {
                            await addSessionExercises(sessionId, selected.map(e => e.id));
                        } catch (e) {
                            await showNoticeModal("Couldn't change the workout. Check your connection and try again.");
                            return reopenSummary();
                        }
                        const opened = await editPastSession(workout.id, sessionId, sessionDate,
                            { exerciseId: selected[0].id, onBack: reopenSummary, onDone: reopenSummary });
                        if (!opened) reopenSummary();
                    }
                });
            };
            const more = createMoreButton("Session options", function() {
                return [{ label: "Add exercise", onSelect: addExercises },
                        { label: "Delete session", danger: true, onSelect: async function() {
                    const when = sessionDate ? ` from ${formatSessionDate(sessionDate)}` : "";
                    const confirmed = await showConfirmModal(
                        `Delete the session${when}? Its sets are removed permanently.`, "Delete");
                    if (!confirmed) return;
                    try {
                        await deleteSession(sessionId);
                    } catch (e) {
                        await showNoticeModal("Couldn't delete it. Check your connection and try again.");
                        return;
                    }
                    if (state.currentSessionId === sessionId) clearCurrentSession();
                    onBack();
                } }];
            });
            more.classList.add("plain");
            more.id = "summary-more-btn";
            target.querySelector(".summary-title-row").appendChild(more);
        }
    }

    const exercisesContainer = target.querySelector("#summary-exercises");
    let exercises;
    let hints;
    let extras;
    try {
        exercises = await exercisesReady;
        workout.exercises = exercises;
        // Each exercise's last time, all asked for at once.
        [hints, extras] = await Promise.all([
            Promise.all(exercises.map(ex => lastTimeOf(workout.id, ex, sessionId))),
            extrasReady
        ]);
    } catch (e) {
        if (heading.isConnected) {
            exercisesContainer.innerHTML = `<p class="empty-sessions">Couldn't load this workout. Check your connection and try again.</p>`;
        }
        // The router falls back to the list when a session is gone.
        throw e;
    }
    if (!heading.isConnected) return; // left the page meanwhile

    const totals = totalsOf(exercises);
    const prev = extras && extras.prev;
    for (const key of ["exercises", "sets", "reps", "volume"]) {
        target.querySelector(`[data-stat="${key}"]`).innerHTML =
            `${statText(key, totals[key])}${prev ? deltaSpan(totals[key] - prev[key], n => bigNumber(n)) : ""}`;
    }
    // What the changes are measured against.
    if (prev && prev.date) {
        const vs = target.querySelector("#summary-vs");
        vs.textContent = `Compared with ${formatShortDate(prev.date)}`;
        vs.hidden = false;
    }
    // How long it took (Start to Finish) as the stopwatch read it, right of
    // the date; nothing for an older session that didn't record it.
    const session = extras && extras.session;
    const dateRow = target.querySelector(".summary-date-row");
    if (dateRow && session && session.durationSeconds != null) {
        const lengthText = formatDuration(session.durationSeconds);
        dateRow.insertAdjacentHTML("beforeend",
            `<span class="summary-length" id="summary-length" aria-label="Workout time ${lengthText}">${STOPWATCH_ICON}<span class="summary-length-time">${lengthText}</span></span>`);
    }

    const cards = document.createDocumentFragment();
    exercises.forEach(function(exercise, i) {
        let lastSets = hints[i].lastSets;
        const elsewhere = hints[i].elsewhere;
        const isUnilateral = exercise.unilateral === true;

        const columns = logColumns(exercise.logType);
        let setsTableHtml = "";
        if (exercise.sets.length > 0) {
            let rows = "";
            if (isUnilateral) {
                const byId = (a, b) => a.id - b.id;
                const leftSets = exercise.sets.filter(s => s.side === "LEFT").sort(byId);
                const rightSets = exercise.sets.filter(s => s.side === "RIGHT").sort(byId);
                const prevLeft = lastSets.filter(s => s.side === "LEFT");
                const prevRight = lastSets.filter(s => s.side === "RIGHT");
                const pairs = Math.max(leftSets.length, rightSets.length);
                for (let k = 0; k < pairs; k++) {
                    rows += setRowHtml(`L${k + 1}`, columns, leftSets[k], prevLeft[k]);
                    rows += setRowHtml(`R${k + 1}`, columns, rightSets[k], prevRight[k]);
                }
            } else {
                for (let k = 0; k < exercise.sets.length; k++) {
                    rows += setRowHtml(String(k + 1), columns, exercise.sets[k], lastSets[k]);
                }
            }
            setsTableHtml = `
                <div class="summary-set-header" data-cols="${columns.length}">
                    <div class="summary-set-num"></div>
                    ${columns.map(col => `<div class="summary-set-cell">${SUMMARY_COLUMNS[col].header}</div>`).join("")}
                </div>
                ${rows}
            `;
        }

        // A finished workout: tapping its box edits it (editSession.js).
        const editable = !onExerciseClick && mode === "final" && sessionId !== null;
        const exerciseCard = document.createElement("div");
        exerciseCard.className = "summary-exercise-card";
        if (onExerciseClick || editable) exerciseCard.classList.add("clickable");
        exerciseCard.innerHTML = `
            <div class="summary-exercise-head">
                <div class="summary-exercise-name">${escapeHtml(exercise.name)}</div>
                <div class="summary-exercise-count">${exercise.sets.length} ${exercise.sets.length === 1 ? "set" : "sets"}</div>
            </div>
            ${elsewhere ? `<p class="last-done-note">Compared with ${escapeHtml(elsewhere.workoutName || "another workout")}, ${formatShortDate(elsewhere.date)}</p>` : ""}
            ${setsTableHtml}
        `;
        if (onExerciseClick) {
            exerciseCard.onclick = function() { onExerciseClick(exercise); };
        } else {
            // The name still opens its details, and the notes panel works as
            // before: neither opens the editing page.
            exerciseCard.querySelector(".summary-exercise-name").onclick = function(e) {
                e.stopPropagation();
                showExerciseReadOnlyModal(exercise);
            };
            const notes = createNotesPanel(exercise);
            notes.addEventListener("click", function(e) { e.stopPropagation(); });
            exerciseCard.appendChild(notes);
            if (editable) {
                const reopen = opts.reopen || function() {
                    return viewSessionSummary(workout.id, sessionId, sessionDate, onBack);
                };
                exerciseCard.onclick = function() {
                    editPastSession(workout.id, sessionId, sessionDate,
                        { exerciseId: exercise.id, onBack: reopen, onDone: reopen });
                };
            }
        }

        cards.appendChild(exerciseCard);
    });
    exercisesContainer.appendChild(cards);
}

// 2730 → "2,730", 62.5 → "62.5".
function bigNumber(n) {
    return Number(formatDecimal(n)).toLocaleString("en-GB");
}

// A stat's value; volume with its kg.
function statText(key, value) {
    return key === "volume" ? `${bigNumber(value)}<span class="stat-unit">kg</span>` : String(value);
}

// Exercises with sets, sets, reps and volume (weight × reps), for the stat boxes.
function totalsOf(exercises) {
    const totals = { exercises: 0, sets: 0, reps: 0, volume: 0 };
    for (const exercise of exercises) {
        if (exercise.sets.length > 0) totals.exercises++;
        for (const set of exercise.sets) {
            totals.sets++;
            totals.reps += set.reps;
            totals.volume += set.weight * set.reps;
        }
    }
    return totals;
}

/* The sets to compare an exercise with: its last time in this workout;
   never done in this workout before (added or swapped in), the last time
   in any workout, saying which (as the live workout does). Failing just
   means no arrows. */
async function lastTimeOf(workoutId, exercise, sessionId) {
    let lastSets = await fetchLastSets(workoutId, exercise.id, sessionId).catch(() => []);
    let elsewhere = null;
    if (lastSets.length === 0 && exercise.sets.length > 0) {
        elsewhere = await fetchLastDone(exercise.id, sessionId ?? undefined).catch(() => null);
        if (elsewhere) lastSets = elsewhere.sets;
    }
    return { lastSets, elsewhere };
}
