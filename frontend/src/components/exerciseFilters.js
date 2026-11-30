import { CATEGORY_ORDER, MUSCLES, LOG_TYPES, EXERCISE_TYPES } from "../config.js";
import { escapeHtml, formatCategoryLabel } from "../utils/format.js";
import { openFilterSheet } from "./filterSheet.js";
import { filterExercises } from "./libraryList.js";

/* The exercise filters, shared by the Exercises tab (views/library.js),
   the Add / Replace picker (views/exercisePicker.js) and Create Workout:
   any number of categories, of muscles and of ways it's logged (logType;
   none picked: all), one type (Compound or Isolation, or any), one side
   (or any), bodyweight only or not. NO_FILTERS shows everything. */
export const NO_FILTERS = { category: [], muscle: [], type: null, logType: [], side: null, bodyweight: false };
const SIDES = [["ONE", "One side"], ["BOTH", "Both sides"]];

/* Filters as kept from before categories and muscles took several picks
   (one value, "ALL" or null), or from now: always the current shape. */
export function normalizeFilters(f) {
    const list = (v, all) => Array.isArray(v) ? v : (v == null || v === all ? [] : [v]);
    return { ...NO_FILTERS, ...(f || {}), category: list(f?.category, "ALL"), muscle: list(f?.muscle, null),
        logType: list(f?.logType, null) };
}

// The one category picked, if exactly one (Create Exercise starts in it).
export function oneCategory(f) {
    return f.category.length === 1 ? f.category[0] : null;
}

export function filtersOn(f) {
    return f.category.length > 0 || f.muscle.length > 0 || f.type !== null || f.logType.length > 0 || f.side !== null || f.bodyweight;
}

// What's picked: a dot on the sliders, and a chip each that unpicks it.
export function drawFilterChips(filterBtn, activeFilters, filters, pick) {
    const on = filtersOn(filters);
    filterBtn.querySelector(".filter-btn-dot").hidden = !on;
    filterBtn.classList.toggle("on", on);
    activeFilters.hidden = !on;
    activeFilters.innerHTML = "";
    const chips = [
        ...filters.category.map(c => [formatCategoryLabel(c), { category: filters.category.filter(x => x !== c) }]),
        ...filters.muscle.map(m => [m, { muscle: filters.muscle.filter(x => x !== m) }]),
        filters.type !== null && [filters.type, { type: null }],
        ...filters.logType.map(t => [LOG_TYPES.find(x => x.value === t)?.label || t, { logType: filters.logType.filter(x => x !== t) }]),
        filters.side !== null && [SIDES.find(x => x[0] === filters.side)[1], { side: null }],
        filters.bodyweight && ["Bodyweight only", { bodyweight: false }]
    ].filter(Boolean);
    for (const [label, off] of chips) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "filter-chip";
        chip.setAttribute("aria-label", `Remove filter ${label}`);
        chip.innerHTML = `${escapeHtml(label)}<span aria-hidden="true">&#10005;</span>`;
        chip.onclick = function() { pick({ ...filters, ...off }); };
        activeFilters.appendChild(chip);
    }
}

/* The Filters sheet (components/filterSheet.js) over `exercises`, saying
   how many match with the search and Custom only as they are. Its rows'
   ids start with idPrefix ("library-pill-row", "picker-pill-row"...). */
export function openExerciseFilters({ idPrefix, filters, exercises, query, customOnly, onChange }) {
    openFilterSheet({
        sections: [
            { key: "category", label: "Category", id: `${idPrefix}-pill-row`, multi: true, options: CATEGORY_ORDER.map(c => [c, formatCategoryLabel(c)]) },
            { key: "muscle", label: "Muscle", id: `${idPrefix}-muscle-row`, small: true, multi: true, options: MUSCLES.map(m => [m, m]) },
            { key: "type", label: "Type", id: `${idPrefix}-type-row`, options: EXERCISE_TYPES.map(t => [t, t]) },
            { key: "logType", label: "Logged as", id: `${idPrefix}-log-row`, small: true, multi: true, options: LOG_TYPES.map(t => [t.value, t.label]) },
            { key: "side", label: "Sides", id: `${idPrefix}-side-row`, options: SIDES },
            { key: "bodyweight", label: "Availability", id: `${idPrefix}-avail-row`, options: [[true, "Bodyweight only"]] }
        ],
        start: filters,
        none: NO_FILTERS,
        onChange,
        count: f => filterExercises(exercises, f.category, query, customOnly, f).length,
        noun: ["exercise", "exercises"],
        idPrefix
    });
}
