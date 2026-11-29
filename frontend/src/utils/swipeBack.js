/* Swiping between pages, as on iPhone. The page follows the finger, fading
   as it goes; let go past a third of the screen (or with a quick flick)
   and it finishes sliding off and the next page slides in; let go before
   that and it springs back.

   - On a page opened from a tab (one with a ‹ Back): a swipe from the
     screen's left edge, rightwards, does what a tap on ‹ Back does.
   - On the four tabs themselves: a sideways swipe anywhere moves to the
     tab beside it (leftwards: Home → Workouts → Calendar → Exercises;
     rightwards: back along that row). Past the first or last tab the page
     only gives a little and springs back. Parts with a sideways gesture of
     their own keep it: Home's week strip, anything that scrolls sideways,
     a row being dragged to reorder, and text boxes.

   Never while something sits over the page (a dialog, a sheet, a ⋮ menu,
   the rest card) or before logging in.

   The page moves as #app-scroll's left/right, not a transform: a
   transformed #app-scroll would become the frame of the page's own
   position: fixed parts (the live workout's bottom bar, the picker's Add
   card), which would then scroll with it. Those parts are shifted along
   with the page instead.

   Under the page, the one it goes to shows as the finger uncovers it: a
   copy of it (utils/pageCopies.js), starting a little to the side and
   shaded, moving into place as the swipe goes on. Let go and the real page
   is drawn exactly over that copy. With no copy (after a reload, Back to
   a page not seen since), only the shaded stripes show, and the page
   slides in once drawn.

   After the swipe the page stays off screen until the next one is drawn
   (some read the server first). If nothing is drawn (Back asked first, or
   there was nowhere to go), the page slides back. */
import { noteSwipe } from "./pageTransition.js";
import { copyUnder } from "./pageCopies.js";

const EDGE_PX = 24;        // where a swipe back may start
const DECIDE_PX = 10;      // movement before it's a swipe or a scroll
const DONE_SHARE = 0.33;   // of the screen's width, to go on letting go
const FLICK_PX_MS = 0.5;   // or this fast
const SETTLE_MS = 180;
const FADE_TO = 0.6;       // how much the page fades by the far edge
const END_GIVE = 0.25;     // past the first or last tab: how much it gives
const UNDER_SHIFT = 0.3;   // the page underneath starts this far aside (shaded)
const UNDER_FROM = 0.4;    // and this faint, clearing as the swipe goes on
const CROSS_FROM = 0.4;    // over it, the old page fades only after this share
const CROSS_TO = 0.85;     // …and this much by the far edge
const WAIT_FOR_PAGE_MS = 800;
const TAB_ORDER = ["home", "workouts", "calendar", "exercises"];
const COVERS = ".modal-overlay, .sheet-backdrop.open, .action-menu, .auth-screen, body.rest-timer-open";
// On a tab, touches here keep their own sideways gesture.
const OWN_GESTURE = "#home-strip, input, textarea, select, [contenteditable]";

/* { mode: "back" | "tab", x0, y0, back (its ‹ Back), tab: { prev, next },
   fixed, under (what shows underneath), engaged, dx, samples } */
let drag = null;

export function initSwipeBack() {
    const scroller = document.getElementById("app-scroll");
    const content = document.getElementById("app-content");
    if (!scroller || !content) return;

    document.addEventListener("touchstart", function(e) {
        if (drag || e.touches.length !== 1) return;
        if (document.querySelector(COVERS)) return;
        const t = e.touches[0];
        const base = { x0: t.clientX, y0: t.clientY, fixed: null, engaged: false, dx: 0, samples: [] };
        const back = backButton(content);
        if (back) {
            if (t.clientX <= EDGE_PX) drag = { ...base, mode: "back", back };
            return;
        }
        const tab = currentTab(content);
        if (!tab || !(e.target instanceof Element) || ownsSideways(e.target, content)) return;
        drag = { ...base, mode: "tab", tab };
    }, { passive: true });

    // Not passive: once it's a swipe, the page mustn't scroll as well.
    document.addEventListener("touchmove", function(e) {
        if (!drag) return;
        // A row armed for dragging (utils/dragDrop.js) keeps the finger.
        if (!drag.engaged && e.defaultPrevented) { drag = null; return; }
        const t = e.touches[0];
        const dx = t.clientX - drag.x0;
        const dy = t.clientY - drag.y0;
        if (!drag.engaged) {
            if (Math.abs(dx) < DECIDE_PX && Math.abs(dy) < DECIDE_PX) return;
            // Mostly up/down: a scroll, not a swipe. Back only goes rightwards.
            if (Math.abs(dy) > Math.abs(dx) || (drag.mode === "back" && dx <= 0)) { drag = null; return; }
            drag.engaged = true;
            drag.fixed = fixedParts(content);
            drag.under = null;
            if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
            scroller.classList.add("swipe-back");
        }
        e.preventDefault();
        drag.dx = drag.mode === "back" ? Math.max(0, dx) : tabOffset(drag, dx, scroller);
        drag.samples.push({ x: t.clientX, at: e.timeStamp });
        if (drag.samples.length > 5) drag.samples.shift();
        showUnder(drag);
        place(scroller, drag, drag.dx);
    }, { passive: false });

    const end = function() {
        if (!drag) return;
        const d = drag;
        drag = null;
        if (!d.engaged) return;
        const width = scroller.clientWidth || window.innerWidth;
        const dir = Math.sign(d.dx);   // +1 rightwards, -1 leftwards
        const target = d.mode === "back" ? d.back
            : document.querySelector(`#bottom-nav [data-tab="${dir > 0 ? d.tab.prev : d.tab.next}"]`);
        const v = speed(d.samples) * dir;
        const goes = target && dir !== 0
            && (Math.abs(d.dx) > width * DONE_SHARE || (v > FLICK_PX_MS && Math.abs(d.dx) > 40));
        if (goes) leave(scroller, content, d, dir * width, target);
        else settle(scroller, d, d.dx, 0);
    };
    document.addEventListener("touchend", end, { passive: true });
    document.addEventListener("touchcancel", end, { passive: true });
}

// The page's ‹ Back, if it has one showing.
function backButton(content) {
    for (const b of content.querySelectorAll(".back-link")) {
        if (!b.disabled && b.getClientRects().length > 0) return b;
    }
    return null;
}

/* The tab showing, with the ones either side, when the page is a tab's own
   (the tab bar on screen, nothing opened from it). */
function currentTab(content) {
    if (document.body.classList.contains("nav-hidden") || content.querySelector(".task-flow")) return null;
    const active = document.querySelector("#bottom-nav .nav-tab.active");
    const i = active ? TAB_ORDER.indexOf(active.dataset.tab) : -1;
    if (i < 0) return null;
    return { prev: TAB_ORDER[i - 1] || null, next: TAB_ORDER[i + 1] || null };
}

// Whether a touch here belongs to a sideways gesture of its own.
function ownsSideways(el, content) {
    if (el.closest(OWN_GESTURE)) return true;
    for (let n = el; n && n !== content; n = n.parentElement) {
        const x = getComputedStyle(n).overflowX;
        if ((x === "auto" || x === "scroll") && n.scrollWidth > n.clientWidth + 1) return true;
    }
    return false;
}

// Between tabs: the finger's dx, but only a little past the first or last.
function tabOffset(d, dx, scroller) {
    const open = dx > 0 ? d.tab.prev : d.tab.next;
    if (open) return dx;
    const width = scroller.clientWidth || window.innerWidth;
    return Math.sign(dx) * Math.min(Math.abs(dx) * END_GIVE, width * 0.12);
}

// The page's own position: fixed parts, which don't move with #app-scroll.
function fixedParts(content) {
    return [...content.querySelectorAll("*")].filter(el => getComputedStyle(el).position === "fixed");
}

// How fast the finger was moving at the end, in px per ms (+ rightwards).
function speed(samples) {
    if (samples.length < 2) return 0;
    const a = samples[0], b = samples[samples.length - 1];
    return b.at > a.at ? (b.x - a.x) / (b.at - a.at) : 0;
}

/* What shows under the page: for Back, the page it goes to; between tabs,
   the tab on the side being uncovered (changing if the finger turns). */
function showUnder(d) {
    const want = d.mode === "back" ? "back"
        : d.dx < 0 ? d.tab.next : d.dx > 0 ? d.tab.prev : null;
    if (d.under && d.under.target === want) return;
    if (d.under) d.under.wrap.remove();
    const wrap = document.createElement("div");
    wrap.className = "swipe-under";
    wrap.setAttribute("aria-hidden", "true");
    wrap.inert = true;
    const copy = want ? copyUnder(want) : { layer: null, real: false };
    if (copy.layer) wrap.appendChild(copy.layer);
    const shade = document.createElement("div");
    shade.className = "swipe-under-shade";
    wrap.appendChild(shade);
    document.body.appendChild(wrap);
    d.under = { target: want, wrap, layer: copy.layer, shade, real: copy.real };
}

function dropUnder(d) {
    if (d.under) d.under.wrap.remove();
    d.under = null;
}

/* The page at dx: it fades as it goes (to 40% at the far edge) unless a
   page shows underneath, which moves from a little aside into place, its
   shade clearing. */
function place(scroller, d, dx) {
    const width = scroller.clientWidth || window.innerWidth;
    const p = Math.min(1, Math.abs(dx) / width);
    scroller.style.left = `${dx}px`;
    scroller.style.right = `${-dx}px`;
    /* Over a page underneath: a cross-fade, the old page solid for the
       first part of the swipe (so the two hardly show through each other)
       and fading after it, the new one clearing from faint. With nothing
       underneath, the old page fades all the way. */
    const over = d.under && d.under.layer;
    const fade = over ? Math.max(0, (p - CROSS_FROM) / (1 - CROSS_FROM)) : p;
    scroller.style.opacity = String(1 - (over ? CROSS_TO : FADE_TO) * fade);
    // Over a page: no edge of its own (no shadow, its stripes lined up with
    // the ones behind), so nothing draws a line where the two meet.
    scroller.classList.toggle("swipe-over", !!over);
    scroller.style.backgroundPosition = over ? `${-dx}px 0` : "";
    document.body.style.setProperty("--swipe", p.toFixed(3));
    document.body.classList.toggle("swipe-left", dx < 0);
    for (const el of d.fixed) el.style.translate = dx ? `${dx}px 0` : "";
    if (d.under) {
        if (d.under.layer) {
            d.under.layer.style.translate = `${-Math.sign(dx) * UNDER_SHIFT * width * (1 - p)}px 0`;
            d.under.layer.style.opacity = String(UNDER_FROM + (1 - UNDER_FROM) * p);
        }
        d.under.shade.style.opacity = String(1 - p);
    }
}

function clear(scroller, d) {
    scroller.style.left = scroller.style.right = scroller.style.opacity = scroller.style.backgroundPosition = "";
    scroller.classList.remove("swipe-over");
    document.body.style.removeProperty("--swipe");
    document.body.classList.remove("swipe-left");
    for (const el of d.fixed) el.style.translate = "";
    scroller.classList.remove("swipe-back");
    dropUnder(d);
}

// Eases from one place to another, then calls done.
function settle(scroller, d, from, to, done) {
    const start = performance.now();
    const step = function(now) {
        const k = Math.min(1, (now - start) / SETTLE_MS);
        const eased = 1 - Math.pow(1 - k, 3);
        place(scroller, d, from + (to - from) * eased);
        if (k < 1) requestAnimationFrame(step);
        else if (done) done();
        else clear(scroller, d);
    };
    requestAnimationFrame(step);
}

/* Off the screen, then Back or the tab. With a copy of that page showing
   underneath, the real one is drawn right over it; otherwise it slides in. */
function leave(scroller, content, d, offscreen, target) {
    settle(scroller, d, d.dx, offscreen, function() {
        let finished = false;
        const finish = function(swapped) {
            if (finished) return;
            finished = true;
            observer.disconnect();
            clearTimeout(timer);
            if (swapped) clear(scroller, d);
            else settle(scroller, d, offscreen, 0);
        };
        const observer = new MutationObserver(function() {
            if (content.children.length > 0) finish(true);
        });
        observer.observe(content, { childList: true });
        // Nothing drawn in time (it asked first, or went nowhere): back it comes.
        const timer = setTimeout(function() { finish(false); }, WAIT_FOR_PAGE_MS);
        noteSwipe(d.mode, offscreen > 0 ? "back" : "forward", !!(d.under && d.under.real));
        target.click();
        // A dialog asking first: bring the page back under it.
        if (document.querySelector(".modal-overlay")) finish(false);
    });
}
