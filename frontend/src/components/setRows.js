import { formatMetres } from "../utils/format.js";

/* What a set row is made of, apart from saving it (setInputRow.js): its
   boxes, the values they show, the heading row over them, and the set
   numbers (1, 2, … or L1, R1, …). */

// A row's boxes are its exercise's logColumns; time's headings are min, sec.
const HEADERS = { weight: "Kg", reps: "Reps", rir: "RIR", km: "km", metres: "m" };

/* The raw box values ("" when empty) of a set's numbers, as a row shows
   them: w, r, rir (reps in reserve), the distance as km and as metres (mt;
   a row has only one of the two boxes), and the time as m and s. */
export function boxValues(set, optionalWeight) {
    const v = { w: optionalWeight && !set.weight ? "" : String(set.weight), r: String(set.reps),
        rir: set.rir != null ? String(set.rir) : "", km: "", mt: "", m: "", s: "" };
    if (set.distanceKm != null) {
        v.km = String(set.distanceKm);
        v.mt = formatMetres(set.distanceKm);
    }
    if (set.durationSeconds != null) {
        v.m = String(Math.floor(set.durationSeconds / 60));
        v.s = String(set.durationSeconds % 60).padStart(2, "0");
    }
    return v;
}

// 75 → "1:15"; with a sign for the last-time arrows.
export function formatSeconds(total) {
    const abs = Math.abs(total);
    return `${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, "0")}`;
}

/* A long distance can be wider than the km box: it depends on the digits
   (999.99 is wider than 160.25) and the phone's font, so the box is
   measured. Its text is smaller (.km-long) only while it doesn't fit. */
export function fitKmText(box) {
    box.classList.remove("km-long");
    if (box.scrollWidth > box.clientWidth) box.classList.add("km-long");
}

// A hidden card's boxes have no width to measure, so each km box is
// measured again when its size changes, e.g. when its card is shown.
export const kmBoxResizes = new ResizeObserver(function(entries) {
    for (const entry of entries) fitKmText(entry.target);
});

export function cellHtml(col) {
    if (col === "time") {
        return `
        <div class="set-input-cell set-time-cell" data-col="time">
            <div class="set-time">
                <input type="text" inputmode="numeric" autocomplete="off" maxlength="3" class="set-input min-input" aria-label="Minutes">
                <span class="set-time-colon">:</span>
                <input type="text" inputmode="numeric" autocomplete="off" maxlength="2" class="set-input sec-input" aria-label="Seconds">
            </div>
            <span class="set-input-delta"></span>
        </div>`;
    }
    const input = {
        weight: `<input type="text" inputmode="decimal" autocomplete="off" maxlength="6" class="set-input weight-input">`,
        reps: `<input type="text" inputmode="numeric" autocomplete="off" maxlength="3" class="set-input reps-input">`,
        rir: `<input type="text" inputmode="numeric" autocomplete="off" maxlength="2" class="set-input rir-input" aria-label="Reps in reserve">`,
        km: `<input type="text" inputmode="decimal" autocomplete="off" maxlength="6" class="set-input km-input">`,
        metres: `<input type="text" inputmode="decimal" autocomplete="off" maxlength="6" class="set-input metres-input">`
    }[col];
    return `
        <div class="set-input-cell" data-col="${col}">
            ${input}
            <span class="set-input-delta"></span>
        </div>`;
}

// An exercise's set rows (its sets-N container's children but the header).
export function setRows(container) {
    return Array.from(container.children).filter(c => !c.classList.contains("set-header-row"));
}

/* A one-sided row's partner, the other side of the same set (R2's is L2),
   or null. */
export function partnerOf(rows, row) {
    const side = row.dataset.side;
    const position = rows.filter(r => r.dataset.side === side).indexOf(row);
    const other = side === "LEFT" ? "RIGHT" : "LEFT";
    return rows.filter(r => r.dataset.side === other)[position] || null;
}

export function updateHeaderVisibility(exerciseIndex) {
    const container = document.getElementById("sets-" + exerciseIndex);
    const existingHeader = container.querySelector(".set-header-row");
    const firstRow = Array.from(container.children).find(c => !c.classList.contains("set-header-row"));
    if (firstRow && !existingHeader) {
        container.insertBefore(createHeaderRow(firstRow._columns), container.firstChild);
    } else if (!firstRow && existingHeader) {
        existingHeader.remove();
    }
}

// Headings over the boxes, laid out like a row so each sits over its own;
// the time has one over each of its boxes, min and sec.
function createHeaderRow(columns) {
    const row = document.createElement("div");
    row.className = "set-header-row";
    row.innerHTML = `
        <div class="set-input-num">Set</div>
        ${columns.map(col => col === "time" ? `
        <div class="set-header-cell set-time-cell">
            <div class="set-time">
                <span class="set-time-head">min</span>
                <span class="set-time-colon" aria-hidden="true">:</span>
                <span class="set-time-head">sec</span>
            </div>
        </div>` : `<div class="set-header-cell" data-col="${col}">${HEADERS[col]}</div>`).join("")}
    `;
    return row;
}

export function renumberSetRows(exerciseIndex, exercise) {
    const container = document.getElementById("sets-" + exerciseIndex);
    const isUnilateral = exercise.unilateral === true;
    if (isUnilateral) {
        let leftCount = 0;
        let rightCount = 0;
        for (const child of container.children) {
            if (child.classList.contains("set-header-row")) continue;
            const side = child.dataset.side;
            let label, prev;
            if (side === "LEFT") {
                leftCount++;
                label = `L${leftCount}`;
                prev = exercise.previousLSets[leftCount - 1];
            } else {
                rightCount++;
                label = `R${rightCount}`;
                prev = exercise.previousRSets[rightCount - 1];
            }
            const numEl = child.querySelector(".set-input-num");
            if (numEl) numEl.textContent = label;
            if (numEl) numEl.classList.toggle("has-hint", Boolean(prev));
            if (child._setHint) child._setHint(prev);
            if (child._updateDeltas) child._updateDeltas();
        }
    } else {
        let position = 0;
        for (const child of container.children) {
            if (child.classList.contains("set-header-row")) continue;
            position++;
            const label = String(position);
            const prev = exercise.previousSets[position - 1];
            const numEl = child.querySelector(".set-input-num");
            if (numEl) numEl.textContent = label;
            if (numEl) numEl.classList.toggle("has-hint", Boolean(prev));
            if (child._setHint) child._setHint(prev);
            if (child._updateDeltas) child._updateDeltas();
        }
    }
    container.dispatchEvent(new Event("setrowchange", { bubbles: true }));
}
