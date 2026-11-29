import { openSheet } from "./filterSheet.js";
import { attachLongPressDrag } from "../utils/dragDrop.js";
import { escapeHtml, formatCategoryLabel } from "../utils/format.js";

const X_ICON = `<svg viewBox="0 0 7 7" aria-hidden="true" fill="currentColor">${[0, 1, 2, 3, 4, 5, 6].map(k =>
    `<rect x="${k}" y="${k}" width="1" height="1"/><rect x="${6 - k}" y="${k}" width="1" height="1"/>`).join("")}</svg>`;

/* The ticked exercises in a sheet (filterSheet.js openSheet), in workout
   order, numbered as on the workout's page: hold a row to move it, ✕ to
   take it out, Clear all. Emptied, it closes. Used by Create Workout and
   the Add exercises picker (styles: workouts.css .cw-picked-*).
   get(): the picked exercises in order; set(list): the new order or
   selection; onChange(): redraw the page's ticks and chips after a set.
   startAt: how many the workout has already, so the numbers carry on. */
export function openPickedSheet({ get, set, onChange, startAt = 0 }) {
    if (get().length === 0) return;
    let sheet;
    function change(list) {
        set(list);
        onChange();
    }
    function draw() {
        const picked = get();
        const n = picked.length;
        if (n === 0) { sheet.close(); return; }
        sheet.backdrop.querySelector("#cw-picked-title").textContent = `${n} picked`;
        sheet.backdrop.querySelector("#cw-picked-sub").textContent = n > 1 ? "In workout order · hold to reorder" : "In workout order";
        const list = sheet.backdrop.querySelector("#cw-picked-list");
        list.innerHTML = "";
        picked.forEach(function(exercise, i) {
            const item = document.createElement("li");
            item.className = "exercise-row draggable-row";
            const sub = [exercise.category ? formatCategoryLabel(exercise.category) : null,
                exercise.equipment && exercise.equipment !== "None" ? exercise.equipment : null].filter(Boolean).join(" · ");
            item.innerHTML = `
                <span class="wd-num">${startAt + i + 1}</span>
                <span class="wd-row-text">
                    <span class="wd-row-name">${escapeHtml(exercise.name)}</span>
                    ${sub ? `<span class="wd-sub">${escapeHtml(sub)}</span>` : ""}
                </span>
                <button type="button" class="cw-picked-x" aria-label="Remove ${escapeHtml(exercise.name)}">${X_ICON}</button>`;
            item.querySelector(".cw-picked-x").onclick = function() {
                change(get().filter(e => e.id !== exercise.id));
                draw();
            };
            if (n > 1) {
                attachLongPressDrag(item, {
                    onReorder: function(from, to) {
                        const next = [...get()];
                        const [moved] = next.splice(from, 1);
                        next.splice(to, 0, moved);
                        change(next);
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
            <button type="button" class="big-btn full sheet-show" id="cw-picked-done">Done</button>`,
        fill: function(b, close) {
            b.querySelector("#cw-picked-clear").onclick = function() {
                change([]);
                close();
            };
            b.querySelector("#cw-picked-done").onclick = function() { close(); };
        }
    });
    draw();
}
