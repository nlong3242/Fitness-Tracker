import { escapeHtml, formatCategoryLabel } from "../utils/format.js";
import { groupExercisesByCategory } from "./categoryPills.js";
import { parseMuscles } from "../config.js";

/* The exercises a list shows: those in any of the picked categories
   (muscle groups; none picked: all), only the user's own with Custom only
   on, whose name (or other names, for a built-in) has every word typed in
   the search box, in any order. Used by the library and the picker. more
   (the other filters, optional): { muscle (a list: working any of them),
   type ("Compound" | "Isolation"), equipment (a list: any of them),
   logType (a list), side ("ONE" | "BOTH") }, each [] or null for any. */
export function filterExercises(exercises, categories, query, customOnly, more) {
    const words = (query || "").toLowerCase().split(/\s+/).filter(Boolean);
    const { muscle = [], type = null, equipment = [], logType = [], side = null } = more || {};
    const kit = equipment.map(q => q.toLowerCase());
    return exercises.filter(function(e) {
        if (customOnly && e.builtIn) return false;
        if (categories.length > 0 && !categories.includes(e.category || "CHEST")) return false;
        // Any of the picked muscles, primary or secondary: one it works either way.
        if (muscle.length > 0) {
            const works = [...parseMuscles(e.muscles), ...parseMuscles(e.secondaryMuscles)];
            if (!muscle.some(m => works.includes(m))) return false;
        }
        if (type !== null && e.exerciseType !== type) return false;
        if (logType.length > 0 && !logType.includes(e.logType || "WEIGHT_REPS")) return false;
        if (side !== null && (side === "ONE") !== (e.unilateral === true)) return false;
        if (kit.length > 0 && !kit.includes((e.equipment || "").toLowerCase())) return false;
        // A built-in's other names count too: "ohp" finds Overhead Press.
        const name = `${e.name || ""} ${e.alsoCalled || ""}`.toLowerCase();
        return words.every(w => name.includes(w));
    });
}

// Nothing to show: say why.
export function emptyListMessage(categories, query, customOnly) {
    const what = customOnly ? "Custom exercises" : "exercises";
    if (query && query.trim()) return `No ${what} match "${escapeHtml(query.trim())}".`;
    if (categories.length > 0) return `No ${what} in ${categories.map(formatCategoryLabel).join(", ")}.`;
    return `No ${what} yet.`;
}

/* A row's text: the name, and under it a grey line with the equipment and
   a Custom tag on the user's own (no line when there's neither). The
   muscle group isn't repeated: it's the heading. nameClass: more classes
   for the name (the picker's). */
export function libraryRowTextHtml(exercise, nameClass) {
    const sub = (exercise.equipment ? escapeHtml(exercise.equipment) : "")
        + (exercise.builtIn ? "" : `<span class="library-tag">Custom</span>`);
    return `<div class="library-row-text"><span class="library-name${nameClass ? " " + nameClass : ""}">${escapeHtml(exercise.name)}</span>`
        + (sub ? `<span class="library-sub">${sub}</span>` : "")
        + `</div>`;
}

// The library's row: its text and a ›, opening the exercise.
function buildLibraryRow(exercise, onRowClick) {
    const li = document.createElement("li");
    li.className = "library-row";
    li.dataset.id = exercise.id;
    li.innerHTML = libraryRowTextHtml(exercise)
        + `<span class="library-chevron" aria-hidden="true">&#8250;</span>`;
    li.onclick = function() { onRowClick(exercise); };
    return li;
}

/* buildRow(exercise) (optional): another kind of row, as the picker's
   with a tick box; onRowClick is then unused. */
export function renderLibraryList(container, exercises, selectedCategories, onRowClick, query, customOnly, more, buildRow) {
    const rowFor = buildRow || (exercise => buildLibraryRow(exercise, onRowClick));
    container.innerHTML = "";
    const shown = filterExercises(exercises, selectedCategories, query, customOnly, more);
    if (shown.length === 0) {
        const others = more && ((more.muscle || []).length > 0 || (more.equipment || []).length > 0
            || (more.logType || []).length > 0 || more.type || more.side);
        container.innerHTML = `<div class="empty-sessions">${others && !(query && query.trim())
            ? "No exercises match these filters." : emptyListMessage(selectedCategories, query, customOnly)}</div>`;
        return;
    }

    // A single muscle group is one list; all or several are grouped.
    const selectedCategory = selectedCategories.length === 1 ? selectedCategories[0] : null;
    if (selectedCategory === null) {
        const grouped = groupExercisesByCategory(shown);
        for (const [category, list] of grouped) {
            if (list.length === 0) continue;
            const groupDiv = document.createElement("div");
            groupDiv.className = "library-group";
            const heading = document.createElement("h3");
            heading.className = "library-group-heading section-label";
            heading.innerHTML = `${formatCategoryLabel(category)} <span class="section-count">${list.length}</span>`;
            groupDiv.appendChild(heading);

            const ul = document.createElement("ul");
            for (const exercise of list) {
                ul.appendChild(rowFor(exercise));
            }
            groupDiv.appendChild(ul);
            container.appendChild(groupDiv);
        }
    } else {
        const heading = document.createElement("h3");
        heading.className = "library-group-heading section-label";
        heading.innerHTML = `${formatCategoryLabel(selectedCategory)} <span class="section-count">${shown.length}</span>`;
        container.appendChild(heading);
        const ul = document.createElement("ul");
        for (const exercise of shown) {
            ul.appendChild(rowFor(exercise));
        }
        container.appendChild(ul);
    }
}
