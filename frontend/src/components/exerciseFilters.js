import { CATEGORY_ORDER, MUSCLES, LOG_TYPES, EXERCISE_TYPES, EQUIPMENT } from "../config.js";
import { escapeHtml, formatCategoryLabel } from "../utils/format.js";
import { openFilterSheet } from "./filterSheet.js";
import { filterExercises } from "./libraryList.js";
import { renderCustomToggle } from "./categoryPills.js";

/* The exercise filters, shared by the Exercises tab (views/library.js),
   the Add / Replace picker (views/exercisePicker.js) and Create Workout:
   any number of categories, of muscles, of equipment and of ways it's
   logged (logType; none picked: all), one type (Compound or Isolation, or
   any), one side (or any). NO_FILTERS shows everything. */
export const NO_FILTERS = { category: [], muscle: [], type: null, equipment: [], logType: [], side: null };
const SIDES = [["ONE", "One side"], ["BOTH", "Both sides"]];

/* Filters as kept from before categories and muscles took several picks
   (one value, "ALL" or null), or from now: always the current shape.
   "Bodyweight only" (bodyweight: true, before Equipment) is Body only. */
export function normalizeFilters(f) {
    const list = (v, all) => Array.isArray(v) ? v : (v == null || v === all ? [] : [v]);
    const equipment = list(f?.equipment, null);
    if (f?.bodyweight === true && !equipment.includes("Body only")) equipment.push("Body only");
    const rest = { ...(f || {}) };
    delete rest.bodyweight;
    return { ...NO_FILTERS, ...rest, category: list(f?.category, "ALL"), muscle: list(f?.muscle, null),
        equipment, logType: list(f?.logType, null) };
}

// The one category picked, if exactly one (Create Exercise starts in it).
export function oneCategory(f) {
    return f.category.length === 1 ? f.category[0] : null;
}

function filtersOn(f) {
    return f.category.length > 0 || f.muscle.length > 0 || f.type !== null || f.equipment.length > 0
        || f.logType.length > 0 || f.side !== null;
}

// What's picked: a dot on the sliders, and a chip each that unpicks it.
function drawFilterChips(filterBtn, activeFilters, filters, pick) {
    const on = filtersOn(filters);
    filterBtn.querySelector(".filter-btn-dot").hidden = !on;
    filterBtn.classList.toggle("on", on);
    activeFilters.hidden = !on;
    activeFilters.innerHTML = "";
    const chips = [
        ...filters.category.map(c => [formatCategoryLabel(c), { category: filters.category.filter(x => x !== c) }]),
        ...filters.muscle.map(m => [m, { muscle: filters.muscle.filter(x => x !== m) }]),
        filters.type !== null && [filters.type, { type: null }],
        ...filters.equipment.map(q => [q, { equipment: filters.equipment.filter(x => x !== q) }]),
        ...filters.logType.map(t => [LOG_TYPES.find(x => x.value === t)?.label || t, { logType: filters.logType.filter(x => x !== t) }]),
        filters.side !== null && [SIDES.find(x => x[0] === filters.side)[1], { side: null }]
    ].filter(Boolean);
    for (const [label, off] of chips) {
        activeFilters.appendChild(filterChip(label, () => pick({ ...filters, ...off })));
    }
}

// A picked filter shown as a chip; pressing it (its ✕) unpicks it.
export function filterChip(label, onRemove) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "filter-chip";
    chip.setAttribute("aria-label", `Remove filter ${label}`);
    chip.innerHTML = `${escapeHtml(label)}<span aria-hidden="true">&#10005;</span>`;
    chip.onclick = onRemove;
    return chip;
}

/* The Filters sheet (components/filterSheet.js) over `exercises`, saying
   how many match with the search and Custom only as they are. Its rows'
   ids start with idPrefix ("library-pill-row", "picker-pill-row"...). */
function openExerciseFilters({ idPrefix, filters, exercises, query, customOnly, onChange }) {
    openFilterSheet({
        sections: [
            { key: "category", label: "Category", id: `${idPrefix}-pill-row`, multi: true, options: CATEGORY_ORDER.map(c => [c, formatCategoryLabel(c)]) },
            { key: "muscle", label: "Muscle", id: `${idPrefix}-muscle-row`, small: true, multi: true, options: MUSCLES.map(m => [m, m]) },
            { key: "type", label: "Type", id: `${idPrefix}-type-row`, options: EXERCISE_TYPES.map(t => [t, t]) },
            { key: "equipment", label: "Equipment", id: `${idPrefix}-equip-row`, small: true, multi: true, options: EQUIPMENT.map(q => [q, q]) },
            { key: "logType", label: "Logged as", id: `${idPrefix}-log-row`, small: true, multi: true, options: LOG_TYPES.map(t => [t.value, t.label]) },
            { key: "side", label: "Sides", id: `${idPrefix}-side-row`, options: SIDES }
        ],
        start: filters,
        none: NO_FILTERS,
        onChange,
        count: f => filterExercises(exercises, f.category, query, customOnly, f).length,
        noun: ["exercise", "exercises"],
        idPrefix
    });
}

/* A list of exercises with a search box, Filters and Custom only (the
   library, the picker, Create workout): the elements with ids
   `${idPrefix}-filter-btn`, -active-filters, -eye-btn and -custom-note.
   view: { filters, customOnly }, changed in place as they're picked;
   exercises(): the list the Filters sheet counts in; draw(): the list as
   the view and search.value say. → rerender(), which draws it all again. */
export function wireExerciseFilters({ idPrefix, view, search, exercises, draw }) {
    const filterBtn = document.getElementById(`${idPrefix}-filter-btn`);
    const activeFilters = document.getElementById(`${idPrefix}-active-filters`);
    const toggleButton = document.getElementById(`${idPrefix}-eye-btn`);
    const customNote = document.getElementById(`${idPrefix}-custom-note`);
    function rerender() {
        drawFilterChips(filterBtn, activeFilters, view.filters, pick);
        filterBtn.onclick = function() {
            openExerciseFilters({ idPrefix, filters: view.filters, exercises: exercises(), query: search.value,
                customOnly: view.customOnly, onChange: pick });
        };
        renderCustomToggle(toggleButton, customNote, view.customOnly, function(on) {
            view.customOnly = on;
            rerender();
        });
        draw();
    }
    function pick(next) {
        view.filters = next;
        rerender();
    }
    search.oninput = draw;
    // Return/Search on the keyboard just puts it away.
    search.onkeydown = function(e) { if (e.key === "Enter") search.blur(); };
    return rerender;
}
