import { state, clearCurrentSession } from "../state.js";
import { getStartedWorkoutId, clearStartedWorkout } from "../session.js";
import { clearDrafts } from "../drafts.js";
import {
    createWorkout,
    deleteWorkout,
    fetchWorkouts,
    fetchRepeat,
    keptRepeat,
    linkExerciseToWorkout
} from "../api.js";
import { attachLongPressDrag } from "../utils/dragDrop.js";
import { showConfirmModal } from "../components/modals.js";
import { resetWorkout } from "../components/resetWorkout.js";
import { createMoreButton } from "../components/actionMenu.js";
import { liveWorkout } from "../components/liveWorkout.js";
import { setNavGuard, clearNavGuard } from "../components/bottomNav.js";
import { viewWorkout, scheduleWorkout, repeatMenuItems, isoToday } from "./workoutDetail.js";
import { renderMultiSelectExercisePicker, addExercise } from "./exercisePicker.js";
import { viewPastSessions } from "./pastSessions.js";
import { startWorkout } from "./activeWorkout.js";
import { escapeHtml, formatShortDate, formatCategoryLabel } from "../utils/format.js";
import { pixelArt } from "../utils/pixelArt.js";
import { workoutTypeTag, attachTypeSelect, workoutTypeLabel, UNCATEGORISED, WORKOUT_TYPES } from "../components/workoutType.js";
import { SEARCH_ICON, FILTER_ICON, openFilterSheet } from "../components/filterSheet.js";
import { renderCustomToggle } from "../components/categoryPills.js";
import { setRoute } from "../router.js";

/* Search and the Type filter, as the Exercises tab has them, kept as they
   were left when the tab is opened again. The eye (mine only) is for when
   the app comes with example workouts: it only shows once a workout isn't
   the account's own (builtIn), and hides those. */
const NO_FILTERS = { type: null };
let lastView = { query: "", filters: { ...NO_FILTERS }, mineOnly: false };

function matches(workout, view) {
    const query = view.query.trim().toLowerCase();
    if (query && !workout.name.toLowerCase().includes(query)) return false;
    if (view.filters.type !== null && (workout.type || UNCATEGORISED) !== view.filters.type) return false;
    if (view.mineOnly && workout.builtIn === true) return false;
    return true;
}

export function renderWorkouts() {
    clearNavGuard();
    setRoute("#/workouts");
    const container = document.getElementById("app-content");
    // A main tab: no Back (the tab bar is the way out), Create as a + in
    // the corner (a floating button would sit over the cards' Start).
    container.innerHTML = `
        <header class="tab-head">
            <h1 class="tab-title">Workouts</h1>
            <button type="button" class="tab-head-btn" id="workouts-create-btn" aria-label="Create workout">${PLUS_ICON}</button>
        </header>
        <div class="library-searchbar">
            <label class="search-box">${SEARCH_ICON}<input type="search" id="workouts-search" class="search-box-input" placeholder="Search workouts"
                   autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label>
            <button type="button" class="filter-btn" id="workouts-filter-btn" aria-label="Filters" aria-haspopup="dialog">${FILTER_ICON}<span class="filter-btn-dot" hidden></span></button>
            <button type="button" class="btn-secondary eye-btn" id="workouts-eye-btn" aria-label="Hide example workouts" hidden></button>
        </div>
        <p class="custom-only-note" id="workouts-mine-note" hidden>Showing your own workouts only.</p>
        <div class="active-filters" id="workouts-active-filters" hidden></div>
        <div class="section-label" id="workouts-label"></div>
        <ul id="workout-list" class="workout-cards"></ul>
    `;

    document.getElementById("workouts-create-btn").onclick = function() { renderCreateWorkoutPage(); };

    const list = document.getElementById("workout-list");
    const search = document.getElementById("workouts-search");
    const filterBtn = document.getElementById("workouts-filter-btn");
    const activeFilters = document.getElementById("workouts-active-filters");
    const eye = document.getElementById("workouts-eye-btn");
    const mineNote = document.getElementById("workouts-mine-note");
    const view = { ...lastView, filters: { ...lastView.filters } };
    search.value = view.query;

    function draw() {
        lastView = { ...view, filters: { ...view.filters } };
        search.placeholder = `Search ${state.workouts.length} workout${state.workouts.length === 1 ? "" : "s"}`;
        // What's picked: a dot on the sliders, and a chip that unpicks it.
        const on = view.filters.type !== null;
        filterBtn.querySelector(".filter-btn-dot").hidden = !on;
        filterBtn.classList.toggle("on", on);
        activeFilters.hidden = !on;
        activeFilters.innerHTML = "";
        if (on) {
            const label = workoutTypeLabel(view.filters.type);
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "filter-chip";
            chip.setAttribute("aria-label", `Remove filter ${label}`);
            chip.innerHTML = `${escapeHtml(label)}<span aria-hidden="true">&#10005;</span>`;
            chip.onclick = function() { view.filters = { ...NO_FILTERS }; draw(); };
            activeFilters.appendChild(chip);
        }
        eye.hidden = !state.workouts.some(w => w.builtIn === true);
        if (eye.hidden) view.mineOnly = false;
        renderCustomToggle(eye, mineNote, view.mineOnly, function(next) { view.mineOnly = next; draw(); });
        drawWorkoutRows(list, view);
    }
    filterBtn.onclick = function() {
        openFilterSheet({
            sections: [{ key: "type", label: "Type", id: "workouts-type-row",
                options: [[UNCATEGORISED, "Uncategorised"], ...WORKOUT_TYPES] }],
            start: view.filters,
            none: NO_FILTERS,
            onChange: function(filters) { view.filters = filters; draw(); },
            count: f => state.workouts.filter(w => matches(w, { ...view, filters: f })).length,
            noun: ["workout", "workouts"],
            idPrefix: "workouts"
        });
    };
    search.oninput = function() { view.query = search.value; draw(); };
    // Return/Search on the keyboard just puts it away.
    search.onkeydown = function(e) { if (e.key === "Enter") search.blur(); };
    draw();
    // state.workouts is loaded at startup, so exercise counts can be stale
    // (exercises added or removed since). Draw now, then again once fresh.
    fetchWorkouts().then(function(fresh) {
        state.workouts = fresh;
        if (list.isConnected) draw();
    }).catch(function() { /* keep the cached list */ });
}

const PLUS_ICON = pixelArt([
    "...oo...",
    "...oo...",
    "...oo...",
    "oooooooo",
    "oooooooo",
    "...oo...",
    "...oo...",
    "...oo...",
], { o: "#3B2723" }, "tab-head-icon");

/* A card per workout: its name, type tag and ⋮ (the workout page's other
   actions and Delete); how many exercises and when it was last done; and
   a full-width Start (Resume for the one in progress), so a known workout
   starts in one tap. An empty workout gets + Add exercises instead.
   Tapping the card opens the workout. */
function drawWorkoutRows(list, view) {
    list.innerHTML = "";
    const all = state.workouts.length;
    const shown = state.workouts.filter(w => matches(w, view));
    // "My workouts 6", or "My workouts 1 of 6" while searching or filtering.
    const label = document.getElementById("workouts-label");
    if (label) {
        label.innerHTML = all
            ? `My workouts <span class="section-count">${shown.length === all ? all : `${shown.length} of ${all}`}</span>` : "";
    }
    if (all === 0) {
        list.innerHTML = `<li class="workouts-empty">No workouts yet. Tap + to make your first one.</li>`;
        return;
    }
    if (shown.length === 0) {
        list.innerHTML = `<li class="workouts-empty">No workouts match.</li>`;
        return;
    }
    const live = liveWorkout();
    /* Each workout's repeat, for Edit / Stop repeat in its ⋮: as last
       read this session at once, then the server's (asked for together,
       after the cards are up). One that can't be read just has no items. */
    const today = isoToday();
    const repeats = new Map();
    for (const w of state.workouts) {
        const known = keptRepeat(w.id, today);
        if (known !== undefined) repeats.set(w.id, known);
        fetchRepeat(w.id, today).then(rule => repeats.set(w.id, rule), () => {});
    }
    for (const workout of shown) {
        const item = document.createElement("li");
        item.className = "workout-row workout-card";
        item.onclick = function() { viewWorkout(workout.id); };

        const count = workout.exerciseCount || 0;
        const isLive = live !== null && live.id === workout.id;
        const top = document.createElement("div");
        top.className = "workout-card-top";
        top.innerHTML = `<div class="workout-row-text"><span class="workout-row-name">${escapeHtml(workout.name)}</span></div>`
            + workoutTypeTag(workout.type);
        top.appendChild(createMoreButton(`Options for ${workout.name}`, function() {
            return workoutMenu(workout, {
                addExercise: function() { addExercise(workout.id, renderWorkouts); },
                pastSessions: function() { viewPastSessions(workout.id, renderWorkouts); },
                repeatItems: repeatMenuItems(workout, repeats.get(workout.id), today, renderWorkouts),
                afterReset: renderWorkouts
            });
        }));
        item.appendChild(top);

        const chips = document.createElement("div");
        chips.className = "workout-card-chips";
        chips.innerHTML = `<span class="chip">${count === 0 ? "No exercises" : count === 1 ? "1 exercise" : `${count} exercises`}</span>`
            + (count > 0 ? `<span class="chip-dot" aria-hidden="true">·</span><span class="chip">${lastDoneText(workout.lastDone)}</span>` : "");
        item.appendChild(chips);

        const button = document.createElement("button");
        button.type = "button";
        if (count > 0 || isLive) {
            button.className = "workout-row-start" + (isLive ? " live" : "");
            button.innerHTML = `${isLive ? "Resume Workout" : "Start Workout"}<span class="workout-card-arrow" aria-hidden="true">&#8250;</span>`;
            button.setAttribute("aria-label", `${isLive ? "Resume" : "Start"} ${workout.name}`);
            button.onclick = function(e) {
                e.stopPropagation();
                startWorkout(workout.id, { button: button });
            };
        } else {
            button.className = "btn-secondary workout-card-add";
            button.textContent = "+ Add exercises";
            button.onclick = function(e) {
                e.stopPropagation();
                addExercise(workout.id, renderWorkouts);
            };
        }
        item.appendChild(button);
        list.appendChild(item);
    }
}

// "Done today", "Done yesterday", "Last Mon 24 Nov", or "Never done".
function lastDoneText(iso) {
    if (!iso) return "Never done";
    const [y, m, d] = iso.split("-").map(Number);
    const day = new Date(y, m - 1, d);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const daysAgo = Math.round((today - day) / 86400000);
    if (daysAgo === 0) return "Done today";
    if (daysAgo === 1) return "Done yesterday";
    return `Last ${day.toLocaleDateString("en-GB", { weekday: "short" })} ${formatShortDate(iso)}`;
}

/* A workout's ⋮ (on the list and on its own page). Add exercise and Past
   sessions come back to wherever it was opened from, so the caller passes
   those; no addExercise means no Add exercise item (the workout's page
   has its own button). repeatItems are Edit and Stop for a repeating plan
   (workoutDetail.js repeatMenuItems). afterReset() redraws the page it was opened from once
   Reset workout has gone through. Delete always ends on the list. */
export function workoutMenu(workout, actions) {
    return [
        ...(actions.addExercise ? [{ label: "Add exercise", onSelect: actions.addExercise }] : []),
        { label: "Past sessions", onSelect: actions.pastSessions },
        { label: "Schedule", onSelect: function() { scheduleWorkout(workout); } },
        ...(actions.repeatItems || []),
        { label: "Reset workout", danger: true, onSelect: async function() {
            if (await resetWorkout(workout) && actions.afterReset) actions.afterReset();
        } },
        { label: "Delete workout", danger: true, onSelect: function() { removeWorkout(workout); } }
    ];
}

async function removeWorkout(workout) {
    const confirmed = await showConfirmModal(`Delete workout "${workout.name}"?`, "Delete");
    if (!confirmed) return;
    await deleteWorkout(workout.id);
    // Its sessions go with it, including one still in progress.
    if (state.currentWorkoutId === workout.id) clearCurrentSession();
    if (getStartedWorkoutId() === workout.id) clearStartedWorkout();
    if (getStartedWorkoutId() === null && state.currentSessionId === null) clearDrafts();
    state.workouts = state.workouts.filter(w => w.id !== workout.id);
    renderWorkouts();
}

/* options (optional):
   - onBack(): called instead of renderWorkouts() when Back is tapped (after
     the discard-confirm). Used by callers like the calendar schedule modal
     that want to route back to themselves instead of the workout list.
   - onCreated(newWorkout): called instead of viewWorkout(...) after a
     successful save. Receives the newly-persisted workout. The default
     behaviour (navigate into the workout detail) only fires when this is
     absent.
   options is forwarded through the exercise-picker round-trip so the
   callbacks survive if the user opens Add Exercise mid-flow. */
export function renderCreateWorkoutPage(initialState, options) {
    const draft = initialState || { name: "", type: UNCATEGORISED, pendingExercises: [] };
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Back</button>
        </div>
        <h2 class="page-title">Create Workout</h2>
        <div class="create-workout-form form-card">
            <label for="new-workout-name">Name</label>
            <input type="text" id="new-workout-name" placeholder="e.g. Push Day">
            <label for="new-workout-type">Type</label>
            <button type="button" class="type-field" id="new-workout-type"></button>
        </div>
        <div class="section-label" id="pending-exercises-label">Exercises</div>
        <ul id="pending-exercises-list"></ul>
        <div id="pending-exercises-empty" class="empty-sessions" hidden>No exercises yet.</div>
        <button type="button" class="dashed-add-btn" id="add-exercise-btn">+ Add Exercise</button>
        <div class="page-actions">
            <button class="cw-wide-btn cw-save-btn" id="save-workout-btn" disabled>Save Workout</button>
        </div>
    `;

    const nameInput = document.getElementById("new-workout-name");
    const addExerciseBtn = document.getElementById("add-exercise-btn");
    const saveBtn = document.getElementById("save-workout-btn");
    const backBtn = document.getElementById("back-btn");
    const list = document.getElementById("pending-exercises-list");

    nameInput.value = draft.name;
    const typeBtn = document.getElementById("new-workout-type");
    function showType() {
        typeBtn.innerHTML = `<span>${workoutTypeLabel(draft.type)}</span><span class="type-field-caret" aria-hidden="true">&#9662;</span>`;
        typeBtn.classList.toggle("unset", (draft.type || UNCATEGORISED) === UNCATEGORISED);
    }
    showType();
    attachTypeSelect(typeBtn, draft.type, function(chosen) { draft.type = chosen; showType(); });
    saveBtn.disabled = draft.name.trim() === "";

    function hasUnsavedChanges() {
        return draft.name.trim() !== "" || draft.pendingExercises.length > 0
            || (draft.type || UNCATEGORISED) !== UNCATEGORISED;
    }

    setNavGuard(async function() {
        if (!hasUnsavedChanges()) return true;
        return await showConfirmModal("Discard this workout?", "Discard");
    });

    // Same look as the workout page (workoutDetail.js): one card, a row
    // each with its number in a box, the name over its category and
    // equipment, and a plain ⋮ (Remove); long press to reorder. Nothing is
    // saved until Save Workout, so Remove doesn't ask.
    function renderPendingList() {
        list.innerHTML = "";
        const empty = draft.pendingExercises.length === 0;
        document.getElementById("pending-exercises-empty").hidden = !empty;
        list.hidden = empty;
        document.getElementById("pending-exercises-label").innerHTML = !empty
            ? `Exercises <span class="section-count">${draft.pendingExercises.length}</span>` : "Exercises";
        for (let i = 0; i < draft.pendingExercises.length; i++) {
            const exercise = draft.pendingExercises[i];
            const item = document.createElement("li");
            item.className = "exercise-row draggable-row";
            const sub = [exercise.category ? formatCategoryLabel(exercise.category) : null,
                exercise.equipment && exercise.equipment !== "None" ? exercise.equipment : null].filter(Boolean).join(" · ");
            item.innerHTML = `
                <span class="wd-num">${i + 1}</span>
                <span class="wd-row-text">
                    <span class="wd-row-name">${escapeHtml(exercise.name)}</span>
                    ${sub ? `<span class="wd-sub">${escapeHtml(sub)}</span>` : ""}
                </span>`;
            const more = createMoreButton(`Options for ${exercise.name}`, function() {
                return [{ label: "Remove exercise", danger: true, onSelect: function() {
                    draft.pendingExercises.splice(i, 1);
                    renderPendingList();
                } }];
            });
            more.classList.add("plain");
            item.appendChild(more);
            list.appendChild(item);
            if (draft.pendingExercises.length > 1) {
                attachLongPressDrag(item, {
                    onReorder: function(from, to) {
                        const [moved] = draft.pendingExercises.splice(from, 1);
                        draft.pendingExercises.splice(to, 0, moved);
                        renderPendingList();
                    }
                });
            }
        }
    }
    renderPendingList();

    addExerciseBtn.onclick = async function() {
        draft.name = nameInput.value;
        const workoutLabel = draft.name.trim() || "new workout";
        await renderMultiSelectExercisePicker({
            title: `Add to ${workoutLabel}`,
            workoutLabel: workoutLabel,
            excludedIds: draft.pendingExercises.map(e => e.id),
            onCancel: function() { renderCreateWorkoutPage(draft, options); },
            onConfirm: function(selected) {
                draft.pendingExercises.push(...selected);
                renderCreateWorkoutPage(draft, options);
            }
        });
    };

    nameInput.oninput = function() {
        draft.name = nameInput.value;
        saveBtn.disabled = nameInput.value.trim() === "";
    };

    saveBtn.onclick = async function() {
        const name = nameInput.value.trim();
        if (!name) return;
        saveBtn.disabled = true;
        const newWorkout = await createWorkout({ name: name, type: draft.type || UNCATEGORISED });
        for (const exercise of draft.pendingExercises) {
            await linkExerciseToWorkout(newWorkout.id, exercise.id);
        }
        state.workouts.push(newWorkout);
        clearNavGuard();
        if (options && options.onCreated) {
            options.onCreated(newWorkout);
        } else {
            viewWorkout(newWorkout.id);
        }
    };

    backBtn.onclick = async function() {
        if (hasUnsavedChanges()) {
            const confirmed = await showConfirmModal("Discard this workout?", "Discard");
            if (!confirmed) return;
        }
        clearNavGuard();
        if (options && options.onBack) {
            options.onBack();
        } else {
            renderWorkouts();
        }
    };
}
