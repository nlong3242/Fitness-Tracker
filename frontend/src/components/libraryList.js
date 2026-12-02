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

/* A row's text: the name, and under it a grey line with the equipment,
   "· One side" in green on one-sided exercises (each side logged on its
   own; the Filters sheet's words) and a Custom tag on the user's own (no
   line when there's none of them). The muscle group isn't repeated: it's
   the heading. nameClass: more classes for the name (the picker's). */
export function libraryRowTextHtml(exercise, nameClass) {
    const oneSide = exercise.unilateral === true;
    const sub = (exercise.equipment ? escapeHtml(exercise.equipment) : "")
        + (oneSide && exercise.equipment ? `<span class="library-dot" aria-hidden="true">·</span>` : "")
        + (oneSide ? `<span class="library-side">One side</span>` : "")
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

/* A long list draws its first rows straight away and the rest a chunk per
   frame after, so a slow phone shows the page without waiting for 800+
   rows, and nothing waits long enough to stall a tap or a scroll. The
   whole list is in within a few frames, well inside the 2 s a restored
   scroll keeps trying for. */
const FIRST_ROWS = 100;
const CHUNK_ROWS = 100;
const drawing = new WeakMap(); // container → the frame drawing its next chunk

/* buildRow(exercise) (optional): another kind of row, as the picker's
   with a tick box; onRowClick is then unused. */
export function renderLibraryList(container, exercises, selectedCategories, onRowClick, query, customOnly, more, buildRow) {
    const rowFor = buildRow || (exercise => buildLibraryRow(exercise, onRowClick));
    // A new search or filter replaces a list still being drawn.
    cancelAnimationFrame(drawing.get(container));
    drawing.delete(container);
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
    const sections = selectedCategory === null
        ? [...groupExercisesByCategory(shown)].filter(([, list]) => list.length > 0)
            .map(([category, list]) => ({ category, list, grouped: true }))
        : [{ category: selectedCategory, list: shown, grouped: false }];

    // A section's heading (count and all) and its empty list, added as its
    // first row is drawn.
    function startSection({ category, list, grouped }) {
        const heading = document.createElement("h3");
        heading.className = "library-group-heading section-label";
        heading.innerHTML = `${formatCategoryLabel(category)} <span class="section-count">${list.length}</span>`;
        const ul = document.createElement("ul");
        if (grouped) {
            const groupDiv = document.createElement("div");
            groupDiv.className = "library-group";
            groupDiv.append(heading, ul);
            container.appendChild(groupDiv);
        } else {
            container.append(heading, ul);
        }
        return ul;
    }

    let s = 0, i = 0, ul = null;
    function draw(rows) {
        while (rows > 0 && s < sections.length) {
            const section = sections[s];
            if (i === 0) ul = startSection(section);
            ul.appendChild(rowFor(section.list[i]));
            rows--;
            if (++i === section.list.length) { s++; i = 0; }
        }
        if (s < sections.length) {
            drawing.set(container, requestAnimationFrame(function() {
                // Left the page: no one to draw for.
                if (container.isConnected) draw(CHUNK_ROWS);
                else drawing.delete(container);
            }));
        } else {
            drawing.delete(container);
        }
    }
    draw(FIRST_ROWS);
}
