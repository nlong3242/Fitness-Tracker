import { CATEGORY_ORDER, MUSCLES } from "../config.js";
import { escapeHtml, formatCategoryLabel } from "../utils/format.js";
import { openFilterSheet } from "./filterSheet.js";
import { filterExercises } from "./libraryList.js";

/* The exercise filters, shared by the Exercises tab (views/library.js) and
   the Add / Replace picker (views/exercisePicker.js): one category, one
   muscle, one side (or any), bodyweight only or not. NO_FILTERS shows
   everything. */
export const NO_FILTERS = { category: "ALL", muscle: null, side: null, bodyweight: false };
const SIDES = [["ONE", "One side"], ["BOTH", "Both sides"]];

export function filtersOn(f) {
    return f.category !== "ALL" || f.muscle !== null || f.side !== null || f.bodyweight;
}

// What's picked: a dot on the sliders, and a chip each that unpicks it.
export function drawFilterChips(filterBtn, activeFilters, filters, pick) {
    const on = filtersOn(filters);
    filterBtn.querySelector(".filter-btn-dot").hidden = !on;
    filterBtn.classList.toggle("on", on);
    activeFilters.hidden = !on;
    activeFilters.innerHTML = "";
    const chips = [
        filters.category !== "ALL" && [formatCategoryLabel(filters.category), { category: "ALL" }],
        filters.muscle !== null && [filters.muscle, { muscle: null }],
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
            { key: "category", label: "Category", id: `${idPrefix}-pill-row`, options: CATEGORY_ORDER.map(c => [c, formatCategoryLabel(c)]) },
            { key: "muscle", label: "Muscle", id: `${idPrefix}-muscle-row`, small: true, options: MUSCLES.map(m => [m, m]) },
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
