import { escapeHtml } from "../utils/format.js";

/* A sheet up from the bottom over a dimmed page (library-list.css
   .sheet): its handle, then html. It closes with the handle, a tap
   outside, Esc, a drag down (from anywhere on it, except on parts matching
   noDragFrom, e.g. rows that are dragged to reorder) or close().
   fill(backdrop, close) fills it in before it's measured and shown;
   onClose() runs as it goes. className is added to the sheet. While
   canClose() says false (a set being timed), the handle, a tap outside,
   Esc and a drag do nothing; close() still closes it. Returns
   { backdrop, sheet, close, refit } (refit: after its contents change
   size, so a too-tall body scrolls). label may be the user's own text (an
   exercise's name): it's escaped here. */
export function openSheet({ label, html, className, fill, noDragFrom, onClose, canClose }) {
    const backdrop = document.createElement("div");
    backdrop.className = "sheet-backdrop";
    backdrop.innerHTML = `
        <div class="sheet${className ? " " + className : ""}" role="dialog" aria-label="${escapeHtml(label)}">
            <button type="button" class="sheet-handle" aria-label="Close ${escapeHtml(label.toLowerCase())}"></button>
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
