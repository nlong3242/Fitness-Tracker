import {
    fetchExercises,
    fetchWorkoutExercises,
    linkExerciseToWorkout,
    replaceWorkoutExercise
} from "../api.js";
import { showConfirmModal } from "../components/modals.js";
import { findWorkout } from "../state.js";
import { escapeHtml, formatCategoryLabel } from "../utils/format.js";
import { renderExerciseCreatePage } from "./exerciseEdit.js";
import {
    renderCategoryPillRow,
    renderCustomToggle,
    groupExercisesByCategory
} from "../components/categoryPills.js";
import { filterExercises, exerciseNameHtml, emptyListMessage } from "../components/libraryList.js";
import { viewWorkout } from "./workoutDetail.js";
import { alignPageStrips } from "../utils/pageStrip.js";

// kept: { selectedIds, category, query } to start from (back from Create Exercise).
// opts.single: only one can be ticked (Replace exercise); opts.confirmLabel(count)
// gives the button's text (default "Add n to <workout>").
export async function renderMultiSelectExercisePicker(opts, kept) {
    const confirmLabel = opts.confirmLabel || (n => `Add ${n} to "${opts.workoutLabel}"`);
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <h2>${escapeHtml(opts.title)}</h2>
        <div class="page-actions task-flow">
            <button id="picker-create-btn">Create Exercise</button>
            <button class="btn-secondary" id="picker-cancel-btn" data-nav="back">Cancel</button>
            <button type="button" class="btn-secondary eye-btn" id="picker-eye-btn" aria-label="Hide built-in exercises"></button>
        </div>
        <input type="search" id="picker-search" class="library-search" placeholder="Search exercises"
               autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
        <p class="custom-only-note" id="picker-custom-note" hidden>Showing your Custom exercises only.</p>
        <div id="picker-pill-row" class="library-pill-row"></div>
        <div id="picker-list"></div>
        <div class="picker-action-footer page-strip">
            <div class="picker-action-bar">
                <button type="button" id="picker-clear-btn" aria-label="Clear selection">
                    <svg viewBox="0 0 7 7" aria-hidden="true" fill="currentColor">
                        ${[0, 1, 2, 3, 4, 5, 6].map(i => `<rect x="${i}" y="${i}" width="1" height="1"/><rect x="${6 - i}" y="${i}" width="1" height="1"/>`).join("")}
                    </svg>
                </button>
                <button id="picker-add-btn" disabled>${escapeHtml(confirmLabel(0))}</button>
            </div>
        </div>
    `;

    const allExercises = await fetchExercises();
    const excludedIds = new Set(opts.excludedIds || []);
    const available = allExercises.filter(e => !excludedIds.has(e.id));

    const pillContainer = document.getElementById("picker-pill-row");
    const toggleButton = document.getElementById("picker-eye-btn");
    const customNote = document.getElementById("picker-custom-note");
    const listContainer = document.getElementById("picker-list");
    const addBtn = document.getElementById("picker-add-btn");

    let selectedCategory = kept?.category || "ALL";
    let customOnly = !!kept?.customOnly;
    const selectedIds = new Set(kept?.selectedIds || []);

    // The button floats in only once something is ticked. Its text stays
    // as it was while it slides away, rather than flashing "Add 0".
    function updateAddBtn() {
        addBtn.disabled = selectedIds.size === 0;
        addBtn.closest(".picker-action-footer").classList.toggle("shown", selectedIds.size > 0);
        alignPageStrips();
        if (selectedIds.size > 0) addBtn.textContent = confirmLabel(selectedIds.size);
    }

    function buildSelectableRow(exercise) {
        const row = document.createElement("label");
        row.className = "picker-select-row";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "picker-checkbox";
        checkbox.checked = selectedIds.has(exercise.id);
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
        const nameSpan = document.createElement("span");
        nameSpan.className = "picker-select-name";
        nameSpan.innerHTML = exerciseNameHtml(exercise);
        row.appendChild(checkbox);
        row.appendChild(nameSpan);
        return row;
    }

    function renderList() {
        listContainer.innerHTML = "";
        if (available.length === 0) {
            listContainer.innerHTML = `<div class="empty-sessions">${allExercises.length === 0 ? 'No exercises in your library yet. Click "Create Exercise" to add one.' : 'Every library exercise is already in this workout.'}</div>`;
            return;
        }
        const shown = filterExercises(available, selectedCategory, search.value, customOnly);
        if (shown.length === 0) {
            listContainer.innerHTML = `<div class="empty-sessions">${emptyListMessage(selectedCategory, search.value, customOnly)}</div>`;
            return;
        }
        if (selectedCategory === "ALL") {
            const grouped = groupExercisesByCategory(shown);
            for (const [category, list] of grouped) {
                if (list.length === 0) continue;
                const heading = document.createElement("h3");
                heading.className = "library-group-heading";
                heading.textContent = formatCategoryLabel(category);
                listContainer.appendChild(heading);
                for (const exercise of list) {
                    listContainer.appendChild(buildSelectableRow(exercise));
                }
            }
        } else {
            for (const exercise of shown) {
                listContainer.appendChild(buildSelectableRow(exercise));
            }
        }
    }

    const search = document.getElementById("picker-search");
    search.value = kept?.query || "";
    search.oninput = renderList;
    search.onkeydown = function(e) { if (e.key === "Enter") search.blur(); };

    function rerender() {
        renderCategoryPillRow(pillContainer, selectedCategory, function(cat) {
            selectedCategory = cat;
            rerender();
        });
        renderCustomToggle(toggleButton, customNote, customOnly, function(on) {
            customOnly = on;
            rerender();
        });
        renderList();
    }
    rerender();
    updateAddBtn();

    // Create Exercise is a page of its own; coming back redraws the picker
    // with the ticks and filters kept (and a new exercise ticked).
    document.getElementById("picker-create-btn").onclick = function() {
        const kept = { selectedIds: [...selectedIds], category: selectedCategory, customOnly, query: search.value };
        renderExerciseCreatePage({
            category: selectedCategory,
            onCancel: function() { renderMultiSelectExercisePicker(opts, kept); },
            onCreated: function(created) {
                renderMultiSelectExercisePicker(opts, {
                    selectedIds: opts.single ? [created.id] : [...kept.selectedIds, created.id],
                    category: created.category,
                    customOnly: kept.customOnly,
                    query: ""   // so the new one shows
                });
            }
        });
    };

    // ✕ on the floating bar: untick everything (the bar then slides away).
    document.getElementById("picker-clear-btn").onclick = function() {
        selectedIds.clear();
        for (const box of listContainer.querySelectorAll(".picker-checkbox")) box.checked = false;
        updateAddBtn();
    };

    document.getElementById("picker-cancel-btn").onclick = function() {
        opts.onCancel();
    };

    addBtn.onclick = async function() {
        if (selectedIds.size === 0) return;
        addBtn.disabled = true;
        const selected = available.filter(e => selectedIds.has(e.id));
        await opts.onConfirm(selected);
    };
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
            for (const ex of selected) {
                await linkExerciseToWorkout(workout.id, ex.id);
            }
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
        confirmLabel: () => "Replace",
        onCancel: function() { viewWorkout(workoutId); },
        onConfirm: async function(selected) {
            const resp = await replaceWorkoutExercise(workout.id, exercise.id, selected[0].id);
            if (!resp.ok) await showConfirmModal("Couldn't replace the exercise.", "OK");
            viewWorkout(workoutId);
        }
    });
}
