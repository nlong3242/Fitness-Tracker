import { state, clearCurrentSession } from "../state.js";
import { getStartedWorkoutId, clearStartedWorkout } from "../session.js";
import { clearDrafts } from "../drafts.js";
import {
    createWorkout,
    deleteWorkout,
    fetchWorkouts,
    fetchRepeat,
    keptRepeat,
    linkExerciseToWorkout,
    fetchExercises
} from "../api.js";
import { showConfirmModal } from "../components/modals.js";
import { resetWorkout } from "../components/resetWorkout.js";
import { createMoreButton } from "../components/actionMenu.js";
import { liveWorkout } from "../components/liveWorkout.js";
import { setNavGuard, clearNavGuard } from "../components/bottomNav.js";
import { viewWorkout, scheduleWorkout, repeatMenuItems, isoToday } from "./workoutDetail.js";
import { addExercise } from "./exercisePicker.js";
import { renderExerciseCreatePage } from "./exerciseEdit.js";
import { renderLibraryList, libraryRowTextHtml } from "../components/libraryList.js";
import { NO_FILTERS as NO_EXERCISE_FILTERS, drawFilterChips, openExerciseFilters } from "../components/exerciseFilters.js";
import { alignPinnedHead } from "../utils/pageStrip.js";
import { attachLongPressDrag } from "../utils/dragDrop.js";
import { viewPastSessions } from "./pastSessions.js";
import { startWorkout } from "./activeWorkout.js";
import { escapeHtml, formatShortDate, formatCategoryLabel } from "../utils/format.js";
import { pixelArt } from "../utils/pixelArt.js";
import { workoutTypeTag, attachTypeSelect, workoutTypeLabel, UNCATEGORISED, WORKOUT_TYPES } from "../components/workoutType.js";
import { SEARCH_ICON, FILTER_ICON, openFilterSheet, openSheet } from "../components/filterSheet.js";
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
    // the corner (a floating button would sit over the cards' Start). The
    // title, search and filters are pinned (layout/page.css .pinned-head),
    // as on the Exercises tab; the cards scroll under them.
    container.innerHTML = `
        <div class="pinned-head">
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
        </div>
        <div class="section-label" id="workouts-label"></div>
        <ul id="workout-list" class="workout-cards"></ul>
    `;

    alignPinnedHead(container.querySelector(".pinned-head"));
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
            button.innerHTML = `<svg class="play-glyph" viewBox="0 0 10 12" aria-hidden="true"><path d="M0 0v12l10-6z"/></svg>${isLive ? "Resume Workout" : "Start Workout"}`;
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

/* Create Workout: the name typed straight into the title, the type chip,
   and the library's search, filters and + Create Exercise stay put (a
   .pinned-head, as on a workout's page and the Exercises tab), with the
   library scrolling under them, each row with a tick box that shows its
   place in the workout once ticked (1, 2, 3...), so there's no going to a
   picker and back. Once something is ticked a card floats in at the
   bottom: the picked ones as numbered chips with a ⌃ (either opens a
   sheet listing them in order, to reorder by holding, ✕ to remove, or
   Clear all) over Save Workout, which says how many and asks for a name
   if there's none.

   initialState: the draft to start from (back from Create Exercise).
   options (optional):
   - onBack(): called instead of renderWorkouts() when Back is tapped (after
     the discard-confirm). Used by callers like the calendar schedule modal
     that want to route back to themselves instead of the workout list.
   - onCreated(newWorkout): called instead of viewWorkout(...) after a
     successful save. Receives the newly-persisted workout. The default
     behaviour (navigate into the workout detail) only fires when this is
     absent.
   options is forwarded through Create Exercise so the callbacks survive. */
export function renderCreateWorkoutPage(initialState, options) {
    const draft = initialState || { name: "", type: UNCATEGORISED, pendingExercises: [] };
    const chooser = draft.chooser || { filters: { ...NO_EXERCISE_FILTERS }, customOnly: false, query: "" };
    draft.chooser = chooser;
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="pinned-head wd-head cw-head">
            <div class="page-actions page-top wd-top task-flow">
                <button type="button" class="back-link" id="back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Back</button>
                <h2 class="page-title cw-title-label">Create Workout</h2>
            </div>
            <div class="cw-name-row">
                <input type="text" id="new-workout-name" class="cw-name" placeholder="Workout name"
                       aria-label="Workout name" autocomplete="off" enterkeyhint="done">
                <div class="wd-tags cw-tags">
                    <button type="button" class="type-chip" id="new-workout-type"></button>
                </div>
            </div>
            <p class="cw-name-note" id="cw-name-note" hidden>Give it a name to save it.</p>
            <div class="library-searchbar">
                <label class="search-box">${SEARCH_ICON}<input type="search" id="cw-search" class="search-box-input" placeholder="Search exercises"
                       autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label>
                <button type="button" class="filter-btn" id="cw-filter-btn" aria-label="Filters" aria-haspopup="dialog">${FILTER_ICON}<span class="filter-btn-dot" hidden></span></button>
                <button type="button" class="btn-secondary eye-btn" id="cw-eye-btn" aria-label="Hide built-in exercises"></button>
            </div>
            <p class="custom-only-note" id="cw-custom-note" hidden>Showing your Custom exercises only.</p>
            <div class="active-filters" id="cw-active-filters" hidden></div>
            <button type="button" class="dashed-add-btn pinned-create-btn" id="cw-create-btn">+ Create Exercise</button>
        </div>
        <div id="cw-library" class="library-open picker-open"></div>

        <div class="cw-dock" id="cw-dock">
            <div class="cw-tray">
                <button type="button" class="cw-chips" id="cw-chips" aria-label="See the picked exercises"></button>
                <button type="button" class="cw-up" id="cw-up" aria-label="See the picked exercises"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 8l4-4 4 4"/></svg></button>
            </div>
            <button type="button" id="save-workout-btn">Save Workout</button>
        </div>
    `;

    const nameInput = document.getElementById("new-workout-name");
    const nameNote = document.getElementById("cw-name-note");
    const saveBtn = document.getElementById("save-workout-btn");
    const backBtn = document.getElementById("back-btn");
    const scroller = document.getElementById("app-scroll");
    alignPinnedHead(container.querySelector(".pinned-head"));

    nameInput.value = draft.name;
    nameInput.onkeydown = function(e) { if (e.key === "Enter") nameInput.blur(); };
    const typeBtn = document.getElementById("new-workout-type");
    function showType() {
        // "Type" until one is chosen: shorter than "Uncategorised", beside the name.
        const unset = (draft.type || UNCATEGORISED) === UNCATEGORISED;
        typeBtn.innerHTML = `<span>${unset ? "Type" : workoutTypeLabel(draft.type)}</span><span class="type-chip-caret" aria-hidden="true">&#9662;</span>`;
        typeBtn.classList.toggle("unset", unset);
    }
    showType();
    attachTypeSelect(typeBtn, draft.type, function(chosen) { draft.type = chosen; showType(); });

    function hasUnsavedChanges() {
        return draft.name.trim() !== "" || draft.pendingExercises.length > 0
            || (draft.type || UNCATEGORISED) !== UNCATEGORISED;
    }

    setNavGuard(async function() {
        if (!hasUnsavedChanges()) return true;
        return await showConfirmModal("Discard this workout?", "Discard");
    });

    /* After any change to the picks: the card at the bottom (floats in
       once something is ticked; its text and chips stay as they were while
       it slides away) and the numbers in the library's tick boxes. */
    const dock = document.getElementById("cw-dock");
    const chips = document.getElementById("cw-chips");
    function updatePicked() {
        const n = draft.pendingExercises.length;
        saveBtn.disabled = n === 0;
        dock.classList.toggle("shown", n > 0);
        if (n > 0) {
            saveBtn.textContent = `Save Workout · ${n} exercise${n === 1 ? "" : "s"}`;
            chips.innerHTML = draft.pendingExercises.map((e, i) =>
                `<span class="cw-chip"><b>${i + 1}</b>${escapeHtml(e.name)}</span>`).join("");
            chips.classList.toggle("overflows", chips.scrollWidth > chips.clientWidth + 1);
        }
        const place = new Map(draft.pendingExercises.map((e, i) => [String(e.id), i + 1]));
        for (const row of document.querySelectorAll("#cw-library .picker-select-row")) {
            const at = place.get(row.dataset.id);
            row.querySelector(".picker-checkbox").checked = !!at;
            row.querySelector(".cw-tick-n").textContent = at || "";
        }
    }

    // The library: rows as in the picker, ticked if picked.
    const libraryEl = document.getElementById("cw-library");
    const search = document.getElementById("cw-search");
    const filterBtn = document.getElementById("cw-filter-btn");
    const activeFilters = document.getElementById("cw-active-filters");
    const eyeBtn = document.getElementById("cw-eye-btn");
    const customNote = document.getElementById("cw-custom-note");
    search.value = chooser.query;
    let library = [];

    // The tick box looks like the picker's, with the place in the order
    // where the tick would be (workouts.css .cw-tick).
    function buildSelectableRow(exercise) {
        const row = document.createElement("label");
        row.className = "library-row picker-select-row";
        row.dataset.id = exercise.id;
        row.innerHTML = libraryRowTextHtml(exercise, "picker-select-name");
        const tick = document.createElement("span");
        tick.className = "cw-tick";
        const at = draft.pendingExercises.findIndex(e => e.id === exercise.id) + 1;
        tick.innerHTML = `<input type="checkbox" class="picker-checkbox"${at ? " checked" : ""}><span class="cw-tick-n" aria-hidden="true">${at || ""}</span>`;
        tick.querySelector("input").onchange = function() {
            draft.pendingExercises = draft.pendingExercises.filter(e => e.id !== exercise.id);
            if (this.checked) draft.pendingExercises.push(exercise);
            updatePicked();
        };
        row.appendChild(tick);
        return row;
    }

    function renderLibrary() {
        chooser.query = search.value;
        search.placeholder = `Search ${library.length} exercises`;
        if (library.length === 0) {
            libraryEl.innerHTML = `<div class="empty-sessions">No exercises in your library yet. Tap + Create Exercise to add one.</div>`;
            return;
        }
        renderLibraryList(libraryEl, library, chooser.filters.category, null, search.value, chooser.customOnly, chooser.filters, buildSelectableRow);
    }
    search.oninput = renderLibrary;
    search.onkeydown = function(e) { if (e.key === "Enter") search.blur(); };

    function rerender() {
        drawFilterChips(filterBtn, activeFilters, chooser.filters, pickFilters);
        filterBtn.onclick = function() {
            openExerciseFilters({ idPrefix: "cw", filters: chooser.filters, exercises: library, query: search.value,
                customOnly: chooser.customOnly, onChange: pickFilters });
        };
        renderCustomToggle(eyeBtn, customNote, chooser.customOnly, function(on) {
            chooser.customOnly = on;
            rerender();
        });
        renderLibrary();
    }
    function pickFilters(next) {
        chooser.filters = next;
        rerender();
    }

    fetchExercises().then(function(all) {
        if (!libraryEl.isConnected) return;   // left meanwhile
        library = all;
        rerender();
    });
    updatePicked();

    /* The picked ones in a sheet (filterSheet.js openSheet), in workout
       order, numbered as on the workout's page: hold a row to move it, ✕
       to take it out (unticked in the library too), Clear all. Emptied, it
       closes. */
    function openPicked() {
        if (draft.pendingExercises.length === 0) return;
        let sheet;
        function draw() {
            const n = draft.pendingExercises.length;
            if (n === 0) { sheet.close(); return; }
            sheet.backdrop.querySelector("#cw-picked-title").textContent = `${n} picked`;
            sheet.backdrop.querySelector("#cw-picked-sub").textContent = n > 1 ? "In workout order · hold to reorder" : "In workout order";
            const list = sheet.backdrop.querySelector("#cw-picked-list");
            list.innerHTML = "";
            draft.pendingExercises.forEach(function(exercise, i) {
                const item = document.createElement("li");
                item.className = "exercise-row draggable-row";
                const sub = [exercise.category ? formatCategoryLabel(exercise.category) : null,
                    exercise.equipment && exercise.equipment !== "None" ? exercise.equipment : null].filter(Boolean).join(" · ");
                item.innerHTML = `
                    <span class="wd-num">${i + 1}</span>
                    <span class="wd-row-text">
                        <span class="wd-row-name">${escapeHtml(exercise.name)}</span>
                        ${sub ? `<span class="wd-sub">${escapeHtml(sub)}</span>` : ""}
                    </span>
                    <button type="button" class="cw-picked-x" aria-label="Remove ${escapeHtml(exercise.name)}"><svg viewBox="0 0 7 7" aria-hidden="true" fill="currentColor">${[0, 1, 2, 3, 4, 5, 6].map(k => `<rect x="${k}" y="${k}" width="1" height="1"/><rect x="${6 - k}" y="${k}" width="1" height="1"/>`).join("")}</svg></button>`;
                item.querySelector(".cw-picked-x").onclick = function() {
                    draft.pendingExercises = draft.pendingExercises.filter(e => e.id !== exercise.id);
                    updatePicked();
                    draw();
                };
                if (n > 1) {
                    attachLongPressDrag(item, {
                        onReorder: function(from, to) {
                            const [moved] = draft.pendingExercises.splice(from, 1);
                            draft.pendingExercises.splice(to, 0, moved);
                            updatePicked();
                            draw();
                        }
                    });
                }
                list.appendChild(item);
            });
            sheet.refit();
        }
        sheet = openSheet({
            label: "Picked exercises",
            className: "cw-picked-sheet",
            noDragFrom: "#cw-picked-list",
            html: `
                <div class="sheet-head cw-picked-head">
                    <div>
                        <h2 class="sheet-title" id="cw-picked-title"></h2>
                        <p class="cw-picked-sub" id="cw-picked-sub"></p>
                    </div>
                    <button type="button" class="sheet-clear" id="cw-picked-clear">Clear all</button>
                </div>
                <div class="sheet-body"><ul id="cw-picked-list"></ul></div>
                <button type="button" class="sheet-show" id="cw-picked-done">Done</button>`,
            fill: function(b, close) {
                b.querySelector("#cw-picked-clear").onclick = function() {
                    draft.pendingExercises = [];
                    updatePicked();
                    close();
                };
                b.querySelector("#cw-picked-done").onclick = function() { close(); };
            }
        });
        draw();
    }
    chips.onclick = openPicked;
    document.getElementById("cw-up").onclick = openPicked;

    // Create Exercise is a page of its own; back here with the draft kept,
    // and the new exercise ticked.
    document.getElementById("cw-create-btn").onclick = function() {
        draft.name = nameInput.value;
        renderExerciseCreatePage({
            category: chooser.filters.category,
            onCancel: function() { renderCreateWorkoutPage(draft, options); },
            onCreated: function(created) {
                draft.pendingExercises.push(created);
                renderCreateWorkoutPage(draft, options);
            }
        });
    };

    nameInput.oninput = function() {
        draft.name = nameInput.value;
        if (draft.name.trim()) {
            nameNote.hidden = true;
            nameInput.classList.remove("needs-name");
        }
    };

    saveBtn.onclick = async function() {
        if (draft.pendingExercises.length === 0) return;
        const name = nameInput.value.trim();
        if (!name) {
            nameNote.hidden = false;
            nameInput.classList.add("needs-name");
            scroller.scrollTop = 0;
            nameInput.focus();
            return;
        }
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
