import { pixelArt } from "../utils/pixelArt.js";
import { openSheet } from "./sheet.js";

/* The search box and Filters sheet the Exercises and Workouts tabs share:
   the icons, and the sheet itself (sections of pills, one pick each). */

export const SEARCH_ICON = pixelArt([
    "..oooo...",
    ".o....o..",
    "o......o.",
    "o......o.",
    "o......o.",
    ".o....o..",
    "..oooooo.",
    "......ooo",
    ".......oo",
], { o: "#8C6F64" }, "search-box-icon");

// Sliders: the Filters sheet.
export const FILTER_ICON = pixelArt([
    "....oo..........",
    "oooooooooooooooo",
    "....oo..........",
    "................",
    "..........oo....",
    "oooooooooooooooo",
    "..........oo....",
    "................",
    "......oo........",
    "oooooooooooooooo",
    "......oo........",
], { o: "#3B2723" }, "filter-btn-icon");

/* The Filters sheet (openSheet): a row of pills per section
   (sections: [{ key, label, id, options: [[value, label]], small, multi }]);
   one pick in each section (picking the picked one unpicks it, back to
   none[key]), or with multi any number (the value is a list of the
   picked, in the order shown; none picked is none[key], []); the sections
   together. Every pick applies at once
   (onChange), the list behind it following, and it stays open until it's
   closed: "Show N <noun>", a tap outside, the handle, a drag down or Esc.
   count(filters) is how many would show; ids start with idPrefix. */
export function openFilterSheet({ sections, start, none, onChange, count, noun, idPrefix }) {
    let filters = { ...start };
    const options = Object.fromEntries(sections.map(s => [s.key, s.options]));
    const multi = Object.fromEntries(sections.map(s => [s.key, !!s.multi]));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    let backdrop;
    function draw() {
        for (const row of backdrop.querySelectorAll("[data-section]")) {
            const key = row.dataset.section;
            row.innerHTML = "";
            for (const [value, label] of options[key]) {
                const pill = document.createElement("button");
                pill.type = "button";
                const picked = multi[key] ? filters[key].includes(value) : filters[key] === value;
                pill.className = "filter-pill" + (picked ? " selected" : "");
                pill.textContent = label;
                pill.setAttribute("aria-pressed", String(picked));
                pill.onclick = function() {
                    const next = !multi[key] ? (picked ? none[key] : value)
                        : options[key].map(o => o[0]).filter(v => v === value ? !picked : filters[key].includes(v));
                    filters = { ...filters, [key]: next };
                    changed();
                };
                row.appendChild(pill);
            }
        }
        backdrop.querySelector(`#${idPrefix}-filter-clear`).disabled = sections.every(s => same(filters[s.key], none[s.key]));
        const n = count(filters);
        backdrop.querySelector(`#${idPrefix}-filter-show`).textContent =
            n === 0 ? `No ${noun[1]} match` : `Show ${n} ${n === 1 ? noun[0] : noun[1]}`;
    }
    function changed() {
        draw();
        onChange(filters);
    }
    openSheet({
        label: "Filters",
        className: "filter-sheet",
        html: `
            <div class="sheet-head">
                <h2 class="sheet-title">Filters</h2>
                <button type="button" class="sheet-clear" id="${idPrefix}-filter-clear">Clear</button>
            </div>
            <div class="sheet-body">
                ${sections.map(s => `
                <div class="section-label">${s.label}</div>
                <div id="${s.id}" class="sheet-pills${s.small ? " small" : ""}" data-section="${s.key}"></div>`).join("")}
            </div>
            <button type="button" class="big-btn full sheet-show" id="${idPrefix}-filter-show"></button>`,
        fill: function(b, close) {
            backdrop = b;
            draw();
            b.querySelector(`#${idPrefix}-filter-clear`).onclick = function() {
                filters = { ...none };
                changed();
            };
            b.querySelector(`#${idPrefix}-filter-show`).onclick = function() { close(); };
        }
    });
}
