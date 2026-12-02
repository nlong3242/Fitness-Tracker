import {
    assertOk,
    fetchExercises,
    fetchWorkoutExercises,
    linkExerciseToWorkout,
    replaceWorkoutExercise
} from "../api.js";
import { showNoticeModal } from "../components/modals.js";
import { findWorkout } from "../state.js";
import { escapeHtml } from "../utils/format.js";
import { renderExerciseCreatePage } from "./exerciseEdit.js";
import { renderCustomToggle } from "../components/categoryPills.js";
import { renderLibraryList, libraryRowTextHtml } from "../components/libraryList.js";
import { SEARCH_ICON, FILTER_ICON } from "../components/filterSheet.js";
import { NO_FILTERS, normalizeFilters, oneCategory, drawFilterChips, openExerciseFilters } from "../components/exerciseFilters.js";
import { viewWorkout } from "./workoutDetail.js";
import { alignPinnedHead } from "../utils/pageStrip.js";
import { openPickedSheet } from "../components/pickedSheet.js";

const BACK_GLYPH = `<svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg>`;

/* Add exercises to a workout, or pick the one to Replace another with.
   Laid out like the Exercises tab (views/library.js): a pinned top with
   ‹ Cancel, the title, the search with the Filters sheet and the eye and
   + Create Exercise, and the open list scrolling under it, each row with
   a tick box. Once something is ticked a card floats in at the bottom,
   like Create Workout's (workouts.css .cw-dock). Adding, each tick box
   shows the place it'll take in the workout, carrying on from the ones
   already there (3 in it: 4, 5, 6...), and the card shows them as
   numbered chips with a ⌃, over Add; either opens the same sheet as
   Create Workout's (components/pickedSheet.js) to reorder them, take one
   out or Clear all. Replacing, a plain tick, and the card shows the swap
   (the old one → the ticked one) over Replace.
   opts.startAt: how many are in the workout already (default the
   excluded ones, which are those).
   kept: { selectedIds, filters, customOnly, query } to start from (back
   from Create Exercise). opts.single: only one can be ticked (Replace
   exercise), opts.replacing naming the one it replaces; opts.confirmLabel(count) gives the button's text (default
   "Add n to <workout>"). */
export async function renderMultiSelectExercisePicker(opts, kept) {
    const confirmLabel = opts.confirmLabel || (n => `Add ${n} to "${opts.workoutLabel}"`);
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="pinned-head picker-head">
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="picker-cancel-btn" data-nav="back">${BACK_GLYPH} Cancel</button>
        </div>
        <h2 class="page-title picker-title">${escapeHtml(opts.title)}</h2>
        <div class="library-searchbar">
            <label class="search-box">${SEARCH_ICON}<input type="search" id="picker-search" class="search-box-input" placeholder="Search exercises"
                   autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label>
            <button type="button" class="filter-btn" id="picker-filter-btn" aria-label="Filters" aria-haspopup="dialog">${FILTER_ICON}<span class="filter-btn-dot" hidden></span></button>
            <button type="button" class="btn-secondary eye-btn" id="picker-eye-btn" aria-label="Hide built-in exercises"></button>
        </div>
        <p class="custom-only-note" id="picker-custom-note" hidden>Showing your Custom exercises only.</p>
        <div class="active-filters" id="picker-active-filters" hidden></div>
        <button type="button" class="dashed-add-btn pinned-create-btn" id="picker-create-btn">+ Create Exercise</button>
        </div>
        <div id="picker-list" class="library-open picker-open"></div>
        <div class="picker-fade" aria-hidden="true"></div>
        <div class="cw-dock picker-dock${opts.single ? " single" : ""}" id="picker-dock">
            ${opts.single ? `<div class="picker-swap" id="picker-swap">
                <span class="picker-swap-old">${escapeHtml(opts.replacing || "")}</span>
                <span class="picker-swap-arrow" aria-label="with">→</span>
                <span class="picker-swap-new" id="picker-swap-new"></span>
            </div>` : `<div class="cw-tray">
                <button type="button" class="cw-chips" id="picker-chips" aria-label="See the picked exercises"></button>
                <button type="button" class="cw-up" id="picker-up" aria-label="See the picked exercises"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 8l4-4 4 4"/></svg></button>
            </div>`}
            <button type="button" class="big-btn full" id="picker-add-btn" disabled>${escapeHtml(confirmLabel(0))}</button>
        </div>
    `;

    const allExercises = await fetchExercises();
    const excludedIds = new Set(opts.excludedIds || []);
    const available = allExercises.filter(e => !excludedIds.has(e.id));
    const startAt = opts.startAt ?? excludedIds.size;
    const byId = new Map(available.map(e => [e.id, e]));

    const listContainer = document.getElementById("picker-list");
    // Left for another page while the list loaded.
    if (!listContainer) return;
    alignPinnedHead(container.querySelector(".pinned-head"));
    const filterBtn = document.getElementById("picker-filter-btn");
    const activeFilters = document.getElementById("picker-active-filters");
    const toggleButton = document.getElementById("picker-eye-btn");
    const customNote = document.getElementById("picker-custom-note");
    const addBtn = document.getElementById("picker-add-btn");

    let filters = normalizeFilters(kept?.filters);
    let customOnly = !!kept?.customOnly;
    const selectedIds = new Set(kept?.selectedIds || []);

    // The card floats in only once something is ticked. Its text and chips
    // stay as they were while it slides away, rather than flashing "Add 0".
    // Adding, the tick boxes show each one's place in the workout.
    const dock = document.getElementById("picker-dock");
    const chips = document.getElementById("picker-chips");
    function updateAddBtn() {
        const n = selectedIds.size;
        addBtn.disabled = n === 0;
        dock.classList.toggle("shown", n > 0);
        if (n > 0) addBtn.textContent = confirmLabel(n);
        if (opts.single) {
            // Kept as it was while the card slides away, like the button.
            const picked = n > 0 ? byId.get([...selectedIds][0]) : null;
            if (picked) document.getElementById("picker-swap-new").textContent = picked.name;
            return;
        }
        const ticked = [...selectedIds].map(id => byId.get(id)).filter(Boolean);
        if (n > 0) {
            chips.innerHTML = ticked.map((e, i) =>
                `<span class="cw-chip"><b>${startAt + i + 1}</b>${escapeHtml(e.name)}</span>`).join("");
            chips.classList.toggle("overflows", chips.scrollWidth > chips.clientWidth + 1);
        }
        const place = new Map([...selectedIds].map((id, i) => [String(id), startAt + i + 1]));
        for (const row of listContainer.querySelectorAll(".picker-select-row")) {
            const at = place.get(row.dataset.id);
            row.querySelector(".picker-checkbox").checked = !!at;
            const num = row.querySelector(".cw-tick-n");
            if (num) num.textContent = at || "";
        }
    }

    // A library row with a tick box where the › would be; the whole row
    // ticks. Adding, the box is Create Workout's numbered one.
    function buildSelectableRow(exercise) {
        const row = document.createElement("label");
        row.className = "library-row picker-select-row";
        row.dataset.id = exercise.id;
        row.innerHTML = libraryRowTextHtml(exercise, "picker-select-name");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "picker-checkbox";
        checkbox.checked = selectedIds.has(exercise.id);
        let box = checkbox;
        if (!opts.single) {
            box = document.createElement("span");
            box.className = "cw-tick";
            const at = [...selectedIds].indexOf(exercise.id) + 1;
            box.appendChild(checkbox);
            box.insertAdjacentHTML("beforeend", `<span class="cw-tick-n" aria-hidden="true">${at ? startAt + at : ""}</span>`);
        }
        checkbox.onchange = function() {
            if (opts.single) {
                selectedIds.clear();
                if (checkbox.checked) selectedIds.add(exercise.id);
                for (const other of listContainer.querySelectorAll(".picker-checkbox")) {
                    if (other !== checkbox) other.checked = false;
                }
            } else if (checkbox.checked) selectedIds.add(exercise.id);
            else selectedIds.delete(exercise.id);
            updateAddBtn();
        };
        row.appendChild(box);
        return row;
    }

    const search = document.getElementById("picker-search");
    search.value = kept?.query || "";
    function renderList() {
        search.placeholder = `Search ${available.length} exercises`;
        if (available.length === 0) {
            listContainer.innerHTML = `<div class="empty-sessions">${allExercises.length === 0
                ? "No exercises in your library yet. Tap + Create Exercise to add one."
                : "Every library exercise is already in this workout."}</div>`;
            return;
        }
        renderLibraryList(listContainer, available, filters.category, null, search.value, customOnly, filters, buildSelectableRow);
    }
    search.oninput = renderList;
    search.onkeydown = function(e) { if (e.key === "Enter") search.blur(); };

    function rerender() {
        drawFilterChips(filterBtn, activeFilters, filters, pick);
        filterBtn.onclick = function() {
            openExerciseFilters({ idPrefix: "picker", filters, exercises: available, query: search.value, customOnly, onChange: pick });
        };
        renderCustomToggle(toggleButton, customNote, customOnly, function(on) {
            customOnly = on;
            rerender();
        });
        renderList();
    }
    function pick(next) {
        filters = next;
        rerender();
    }
    rerender();
    updateAddBtn();

    // Create Exercise is a page of its own; coming back redraws the picker
    // with the ticks and filters kept (and a new exercise ticked, shown in
    // its category).
    document.getElementById("picker-create-btn").onclick = function() {
        const kept = { selectedIds: [...selectedIds], filters, customOnly, query: search.value };
        renderExerciseCreatePage({
            category: oneCategory(filters),
            onCancel: function() { renderMultiSelectExercisePicker(opts, kept); },
            onCreated: function(created) {
                renderMultiSelectExercisePicker(opts, {
                    selectedIds: opts.single ? [created.id] : [...kept.selectedIds, created.id],
                    filters: { ...NO_FILTERS, category: [created.category] },
                    customOnly: kept.customOnly,
                    query: ""   // so the new one shows
                });
            }
        });
    };

    // ⌃ or the chips: the picked ones in a sheet, to reorder, take one
    // out or Clear all (the card then slides away).
    function openPicked() {
        openPickedSheet({
            get: () => [...selectedIds].map(id => byId.get(id)).filter(Boolean),
            set: list => {
                selectedIds.clear();
                for (const e of list) selectedIds.add(e.id);
            },
            onChange: updateAddBtn,
            startAt
        });
    }
    if (!opts.single) {
        chips.onclick = openPicked;
        document.getElementById("picker-up").onclick = openPicked;
    }

    document.getElementById("picker-cancel-btn").onclick = function() {
        opts.onCancel();
    };

    addBtn.onclick = async function() {
        if (selectedIds.size === 0) return;
        addBtn.disabled = true;
        // In the order they were ticked (a Set keeps it), so the last one
        // picked ends up last in the workout, not wherever A-Z puts it.
        const selected = [...selectedIds].map(id => byId.get(id)).filter(Boolean);
        await opts.onConfirm(selected);
    };
}

// A link that failed (the rest went in).
export function couldntAdd(missed) {
    return `Couldn't add ${missed === 1 ? "one exercise" : `${missed} exercises`}. Check your connection and try again.`;
}

// onDone: where Cancel and Add go (default the workout's page).
export async function addExercise(workoutId, onDone) {
    const done = onDone || function() { viewWorkout(workoutId); };
    const workout = findWorkout(workoutId);
    const workoutExercises = await fetchWorkoutExercises(workout.id);
    const excludedIds = workoutExercises.map(e => e.id);
    await renderMultiSelectExercisePicker({
        title: `Add to ${workout.name}`,
        workoutLabel: workout.name,
        excludedIds: excludedIds,
        onCancel: done,
        onConfirm: async function(selected) {
            let missed = 0;
            for (const ex of selected) {
                try {
                    assertOk(await linkExerciseToWorkout(workout.id, ex.id));
                } catch (e) {
                    missed++;
                }
            }
            if (missed) await showNoticeModal(couldntAdd(missed));
            done();
        }
    });
}

// Replace exercise (the workout page's ⋮ menu): pick one, and it takes the
// old one's place in the workout's order.
export async function replaceExercise(workoutId, exercise) {
    const workout = findWorkout(workoutId);
    const workoutExercises = await fetchWorkoutExercises(workout.id);
    await renderMultiSelectExercisePicker({
        title: `Replace ${exercise.name}`,
        workoutLabel: workout.name,
        excludedIds: workoutExercises.map(e => e.id),
        single: true,
        replacing: exercise.name,
        confirmLabel: () => "Replace",
        onCancel: function() { viewWorkout(workoutId); },
        onConfirm: async function(selected) {
            const resp = await replaceWorkoutExercise(workout.id, exercise.id, selected[0].id);
            if (!resp.ok) await showNoticeModal("Couldn't replace the exercise.");
            viewWorkout(workoutId);
        }
    });
}
