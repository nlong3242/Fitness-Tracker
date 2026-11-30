import { pixelArt } from "../utils/pixelArt.js";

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

/* A sheet up from the bottom over a dimmed page (library-list.css
   .sheet): its handle, then html. It closes with the handle, a tap
   outside, Esc, a drag down (from anywhere on it, except on parts matching
   noDragFrom, e.g. rows that are dragged to reorder) or close().
   fill(backdrop, close) fills it in before it's measured and shown;
   onClose() runs as it goes. className is added to the sheet. While
   canClose() says false (a set being timed), the handle, a tap outside,
   Esc and a drag do nothing; close() still closes it. Returns
   { backdrop, sheet, close, refit } (refit: after its contents change
   size, so a too-tall body scrolls). */
export function openSheet({ label, html, className, fill, noDragFrom, onClose, canClose }) {
    const backdrop = document.createElement("div");
    backdrop.className = "sheet-backdrop";
    backdrop.innerHTML = `
        <div class="sheet${className ? " " + className : ""}" role="dialog" aria-label="${label}">
            <button type="button" class="sheet-handle" aria-label="Close ${label.toLowerCase()}"></button>
            ${html}
        </div>
    `;
    const sheet = backdrop.querySelector(".sheet");
    if (fill) fill(backdrop, close);
    const closable = () => !canClose || canClose();
    function closeByHand() { if (closable()) close(); }
    backdrop.querySelector(".sheet-handle").onclick = closeByHand;
    backdrop.onclick = function(e) { if (e.target === backdrop) closeByHand(); };
    function onKey(e) { if (e.key === "Escape") closeByHand(); }
    document.addEventListener("keydown", onKey);
    document.body.appendChild(backdrop);
    function refit() {
        const body = sheet.querySelector(".sheet-body");
        sheet.classList.toggle("scrolls", !!body && body.scrollHeight > body.clientHeight + 1);
    }
    refit();
    requestAnimationFrame(function() { backdrop.classList.add("open"); });

    /* Dragged down from anywhere on it, it follows the finger; let go far
       enough down (or flicked down) and it closes as it was, else it
       springs back. A drag never counts as a tap on what's under it. */
    let drag = null;
    sheet.addEventListener("pointerdown", function(e) {
        if (closed || (e.pointerType === "mouse" && e.button !== 0)) return;
        // A body too tall to fit scrolls instead; then only the top drags.
        if (sheet.classList.contains("scrolls") && e.target.closest(".sheet-body")) return;
        if (noDragFrom && e.target.closest(noDragFrom)) return;
        if (!closable()) return;
        drag = { id: e.pointerId, y: e.clientY, moved: false, dy: 0, samples: [{ y: e.clientY, t: e.timeStamp }] };
    });
    sheet.addEventListener("pointermove", function(e) {
        if (!drag || e.pointerId !== drag.id) return;
        const dy = Math.max(0, e.clientY - drag.y);
        if (!drag.moved && Math.abs(e.clientY - drag.y) < 6) return;
        if (!drag.moved) {
            drag.moved = true;
            sheet.setPointerCapture(e.pointerId);
            sheet.style.transition = "none";
        }
        drag.samples.push({ y: e.clientY, t: e.timeStamp });
        if (drag.samples.length > 20) drag.samples.shift();
        drag.dy = dy;
        sheet.style.transform = `translateY(${dy}px)`;
    });
    function endDrag(e) {
        if (!drag || e.pointerId !== drag.id) return;
        const ended = drag;
        drag = null;
        if (!ended.moved) return;
        // Swallow the click this drag ends with (it comes straight after
        // pointerup, if at all), and only that one.
        const swallow = function(c) { c.stopPropagation(); c.preventDefault(); };
        sheet.addEventListener("click", swallow, true);
        setTimeout(function() { sheet.removeEventListener("click", swallow, true); }, 0);
        sheet.style.transition = "";
        if (e.type !== "pointercancel" && (ended.dy > Math.min(90, sheet.offsetHeight / 3) || flickSpeed(ended.samples, e) > 0.5)) {
            close();
        } else {
            sheet.style.transform = "";
        }
    }
    /* How fast it was moving down as it was let go (px per ms): over the
       last 80 ms, not the last two moves (they can come bunched, a slow
       drag looking like a flick); 0 if the finger had stopped. */
    function flickSpeed(samples, up) {
        const recent = samples.filter(p => up.timeStamp - p.t <= 80);
        if (recent.length === 0) return 0;
        const first = recent[0];
        return (up.clientY - first.y) / Math.max(16, up.timeStamp - first.t);
    }
    sheet.addEventListener("pointerup", endDrag);
    sheet.addEventListener("pointercancel", endDrag);

    let closed = false;
    function close() {
        if (closed) return;
        closed = true;
        document.removeEventListener("keydown", onKey);
        // From wherever a drag left it, down and out.
        sheet.style.transition = "";
        sheet.style.transform = "";
        backdrop.classList.remove("open");
        if (onClose) onClose();
        const done = function() { backdrop.remove(); };
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) done();
        else setTimeout(done, 220);
    }
    return { backdrop, sheet, close, refit };
}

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
