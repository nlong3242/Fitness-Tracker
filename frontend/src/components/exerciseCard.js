import { createInputRow } from "./setInputRow.js";
import { updateHeaderVisibility, renumberSetRows, setRows } from "./setRows.js";
import { showExerciseReadOnlyModal } from "./modals.js";
import { createNotesPanel } from "./notesPanel.js";
import { createMoreButton } from "./actionMenu.js";
import { escapeHtml, formatShortDate, formatCategoryLabel } from "../utils/format.js";
import { logColumns, optionalColumns } from "../config.js";
import { openSetTimer } from "./setTimer.js";
import { STOPWATCH_ICON } from "./restTimer.js";
import { hasSetVideo } from "../utils/setVideo.js";

/* An exercise's card on the set-logging page, shared by the live workout
   (views/activeWorkout.js) and editing a finished one (views/editSession.js). */

// The last-done chip's clock (a circle with an arrow turning back).
const CLOCK_ICON = '<svg class="last-done-clock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v4h4"/><path d="M12 7.5V12l3 2"/></svg>';

/* Last time's sets become the rows' hints and arrows: this workout's, or,
   when it was never done here, the last time in any workout (elsewhere,
   from GET /exercises/{id}/last-done). */
export function setHints(exercise, lastSets, elsewhere) {
    exercise.previousSets = elsewhere ? elsewhere.sets : lastSets;
    if (exercise.unilateral === true) {
        exercise.previousLSets = exercise.previousSets.filter(s => s.side === "LEFT");
        exercise.previousRSets = exercise.previousSets.filter(s => s.side === "RIGHT");
    }
}

/* Replace / Remove asking first: "The set you logged for Bench is deleted."
   / "The 3 sets … are deleted." With the exercise's sets (an exercise:
   its sets and sidedness), the videos that go with them too (iPhone app):
   "…, and its video." / "…, and the video of set 2." / "…, and the
   videos of sets L1 and R2." / "…, and their videos." */
export function loggedSetsGo(n, name, exercise) {
    const sets = n === 1
        ? `The set you logged for ${name} is deleted`
        : `The ${n} sets you logged for ${name} are deleted`;
    const filmed = exercise ? filmedSetLabels(exercise) : [];
    if (!filmed.length) return sets + ".";
    if (n === 1) return sets + ", and its video.";
    if (filmed.length === n) return sets + ", and their videos.";
    if (filmed.length === 1) return sets + `, and the video of set ${filmed[0]}.`;
    return sets + `, and the videos of sets ${filmed.slice(0, -1).join(", ")} and ${filmed[filmed.length - 1]}.`;
}

/* The labels the rows show (1, 2, … or L1, R1, …; setRows.js
   renumberSetRows) of the exercise's sets that have a video: read off its
   card (empty rows count in the numbering there), else worked out from
   the sets' order. */
function filmedSetLabels(exercise) {
    const card = document.querySelector(`.exercise-card[data-exercise-id="${exercise.id}"]`);
    if (card) {
        return [...card.querySelectorAll(".set-input-row")]
            .filter(row => row._savedSet && hasSetVideo(row._savedSet))
            .map(row => row.querySelector(".set-input-num").textContent.trim());
    }
    const one = exercise.unilateral === true;
    let all = 0, left = 0, right = 0;
    const labels = [];
    for (const set of exercise.sets || []) {
        let label;
        if (!one) label = String(++all);
        else if (set.side === "LEFT") label = `L${++left}`;
        else label = `R${++right}`;
        if (hasSetVideo(set)) labels.push(label);
    }
    return labels;
}

/* A timed card (Plank, a run, a carry): its rows show only what's logged
   (setInputRow.js .timed); "⏱ Time set n" opens the set timer for the
   first set not logged yet, adding one when there's none, and a logged
   set's row opens it to change that set. card._resumeTimer(saved) opens
   it again on the set it was timing (setTimer.js resumeSetTimer). */
function wireTimedSets(card, button, workout, exercise, i, columns) {
    const isUnilateral = exercise.unilateral === true;
    const optional = optionalColumns(exercise.logType);
    const container = () => document.getElementById("sets-" + i);
    const rows = () => setRows(container());
    const isFree = r => !r.classList.contains("saved") && !r.classList.contains("has-values")
        && !r.classList.contains("save-failed");
    // Its place among its side's rows (from 0), and its name: "Set 2 · Left".
    const posOf = r => rows().filter(x => (x.dataset.side || null) === (r.dataset.side || null)).indexOf(r);
    const labelOf = r => `Set ${posOf(r) + 1}${r.dataset.side ? (r.dataset.side === "LEFT" ? " · Left" : " · Right") : ""}`;

    function nextRow() {
        return rows().find(isFree) || null;
    }
    function refresh() {
        const next = nextRow();
        let label;
        if (next) {
            label = labelOf(next);
        } else {
            const n = (isUnilateral ? rows().filter(r => r.dataset.side === "LEFT").length : rows().length) + 1;
            label = `Set ${n}${isUnilateral ? " · Left" : ""}`;
        }
        // A finished workout's: typed, not timed.
        button.innerHTML = workout.pastSessionId ? "+ Add set"
            : `${STOPWATCH_ICON}<span>Time ${label.replace("Set", "set")}</span>`;
    }
    function open(row, resume) {
        openSetTimer({
            row, name: exercise.name, label: labelOf(row), columns, optional, typed: !!workout.pastSessionId,
            where: { workoutId: workout.id, exerciseId: exercise.id, side: row.dataset.side || null, pos: posOf(row) },
            resume
        });
    }

    button.classList.add("time-set-btn");
    button.onclick = function() {
        let row = nextRow();
        if (!row) {
            const c = container();
            if (isUnilateral) {
                c.appendChild(createInputRow(workout, exercise, i, "LEFT"));
                c.appendChild(createInputRow(workout, exercise, i, "RIGHT"));
            } else {
                c.appendChild(createInputRow(workout, exercise, i, null));
            }
            updateHeaderVisibility(i);
            renumberSetRows(i, exercise);
            row = nextRow();
        }
        if (row) open(row);
    };
    card.addEventListener("setrowchange", refresh);
    card.addEventListener("opentimer", e => open(e.detail.row));
    card._resumeTimer = function(saved) {
        const row = rows().filter(r => (r.dataset.side || null) === (saved.side || null))[saved.pos];
        if (!row) return false;
        open(row, saved);
        return true;
    };
}

/* Builds the card into cards (it must be on the page before its rows are
   numbered): the title (tap for details), an optional ⋮ (menu() returns its
   items), the "Full Body · 8 Dec" chip when the hints are from elsewhere,
   one row per set last time or per saved set (saved sets fill the first
   rows), Add Set and the notes panel. Call setHints first. */
export function appendExerciseCard(cards, workout, exercise, i, { saved, elsewhere, menu }) {
    const isUnilateral = exercise.unilateral === true;
    exercise.sets = saved.slice();

    const card = document.createElement("div");
    card.className = "exercise-card";
    card.dataset.exerciseId = exercise.id;
    // A live set with a time is timed, not typed (setTimer.js).
    const columns = logColumns(exercise.logType);
    const timedCard = columns.includes("time");
    if (timedCard) card.classList.add("timed-sets");
    // Under the name: its category and equipment ("Chest · Barbell").
    const sub = [exercise.category ? formatCategoryLabel(exercise.category) : null,
        exercise.equipment && exercise.equipment !== "None" ? exercise.equipment : null].filter(Boolean).join(" · ");
    // Its place in the workout in a box before the name (the live page
    // renumbers it after a reorder), then the name, then the sets in a box
    // with + Add Set at its foot, and the notes in a box of their own.
    card.innerHTML = `
        <div class="exercise-card-head">
            <span class="exercise-card-num">${i + 1}</span>
            <div class="exercise-card-name">
                <h3 class="exercise-card-title">${escapeHtml(exercise.name)}</h3>
                ${sub ? `<span class="exercise-card-sub">${escapeHtml(sub)}</span>` : ""}
            </div>
        </div>
        <div class="exercise-sets-box">
            <div id="sets-${i}"></div>
        </div>
    `;
    card.querySelector(".exercise-card-title").onclick = function() {
        showExerciseReadOnlyModal(exercise);
    };
    if (menu) {
        const more = createMoreButton(`Options for ${exercise.name}`, menu);
        more.classList.add("plain");
        card.querySelector(".exercise-card-head").appendChild(more);
    }
    // Hints from another workout: a small pink chip after "Chest ·
    // Barbell", on the same line (it wraps under a long one), with a
    // clock: "Full Body · 8 Dec". Read out in full.
    if (elsewhere) {
        const where = elsewhere.workoutName || "another workout";
        const date = formatShortDate(elsewhere.date);
        const chip = document.createElement("span");
        chip.className = "last-done-chip";
        chip.setAttribute("role", "note");
        chip.setAttribute("aria-label", `Last time: from ${where}, ${date}`);
        chip.innerHTML = `${CLOCK_ICON}<span>${escapeHtml(where)} · ${escapeHtml(date)}</span>`;
        const line = document.createElement("span");
        line.className = "exercise-card-subline";
        const sub = card.querySelector(".exercise-card-sub");
        if (sub) line.appendChild(sub);
        line.appendChild(chip);
        card.querySelector(".exercise-card-name").appendChild(line);
    }

    const addSetBtn = document.createElement("button");
    addSetBtn.className = "add-set-btn";
    addSetBtn.textContent = "+ Add Set";
    addSetBtn.onclick = function() {
        const setsContainer = document.getElementById("sets-" + i);
        if (isUnilateral) {
            setsContainer.appendChild(createInputRow(workout, exercise, i, "LEFT"));
            setsContainer.appendChild(createInputRow(workout, exercise, i, "RIGHT"));
        } else {
            setsContainer.appendChild(createInputRow(workout, exercise, i, null));
        }
        updateHeaderVisibility(i);
        renumberSetRows(i, exercise);
    };

    card.querySelector(".exercise-sets-box").appendChild(addSetBtn);
    if (timedCard) wireTimedSets(card, addSetBtn, workout, exercise, i, columns);
    // Notes in their box: "Notes  Add a note  ›", or the note itself.
    const notes = createNotesPanel(exercise);
    notes.querySelector(".notes-toggle-btn").innerHTML =
        `<span class="notes-row-label">Notes</span><span class="notes-row-sub">Add a note</span><span class="notes-row-chevron" aria-hidden="true">&#8250;</span>`;
    card.appendChild(notes);
    cards.appendChild(card);

    const setsContainer = document.getElementById("sets-" + i);
    if (isUnilateral) {
        const savedL = saved.filter(s => s.side === "LEFT");
        const savedR = saved.filter(s => s.side === "RIGHT");
        const pairCount = Math.max(exercise.previousLSets.length, exercise.previousRSets.length,
            savedL.length, savedR.length);
        for (let k = 0; k < pairCount; k++) {
            setsContainer.appendChild(createInputRow(workout, exercise, i, "LEFT", savedL[k]));
            setsContainer.appendChild(createInputRow(workout, exercise, i, "RIGHT", savedR[k]));
        }
    } else {
        const rowCount = Math.max(exercise.previousSets.length, saved.length);
        for (let k = 0; k < rowCount; k++) {
            setsContainer.appendChild(createInputRow(workout, exercise, i, null, saved[k]));
        }
    }
    updateHeaderVisibility(i);
    renumberSetRows(i, exercise);
    return card;
}
