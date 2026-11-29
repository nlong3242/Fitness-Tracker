/* Page changes move, so going somewhere feels like an app rather than a
   website swapping its HTML. Every view draws by replacing #app-content's
   children, so one observer on it sees every page change without any view
   knowing about it.

   - Opening a page: the new one slides in a little from the right and fades
     in, while the old one drifts a little left and fades out.
   - Back (any .back-link, or [data-nav="back"]): the other way round.
   - A tab in the bottom bar: a cross-fade, as tabs sit side by side.
   - Reduce Motion (iOS setting): the new page fades in, nothing slides and
     the old page goes at once.

   The old page is gone from the DOM by the time the observer runs, so what
   fades out is a copy of it (a "ghost"), drawn where it was on screen, on
   top, ignoring taps. Without it the old page vanishes in one frame and the
   empty background blinks before the new one fades in. The copy sits in a
   shadow root, styled with the app's own CSS: the app finds pages by id
   ("is Home showing?") and must never find the copy.

   Only a change the user tapped for animates (within a few seconds of the
   tap, as some pages wait for the server first): startup, a reload and
   auto-end just appear. A page redrawing itself (Settings after a toggle, a
   refresh on a new day) keeps the same route and title, so it doesn't move.

   Scroll: Back, or a tab, returns to where that page was scrolled when it
   was left (the library half-way down, an exercise's History). A page
   opened starts at the top. (Tapping the tab already showing redraws the
   same page from the top: bottomNav.js scrolls up first.) A page still filling in after
   Back (its list from the server) is scrolled again as it grows, for a
   couple of seconds or until a finger touches the screen.

   Elements with position: fixed inside the page (the picker's Add bar, the
   review's Finish, the rest timer bar) would ride along with a transform
   (a transformed parent becomes their frame), so those page parts only fade. */

const SLIDE_PX = 28;
const GHOST_PX = 14;
const SLIDE_MS = 230;
const FADE_MS = 170;
const GHOST_MS = 130;
const TAP_WINDOW_MS = 4000;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
// The old page fades fastest at the start, so it's barely seen.
const EASE_OUT = "cubic-bezier(0, 0, 0.2, 1)";

let tapped = null; // { kind: "forward" | "back" | "tab", at }
let lastScreen = null;
let lastScroll = 0;
let ghost = null;

const RESTORE_FOR_MS = 2000;
const places = new Map();   // a page (route + title) → where it was scrolled when left
let lastPlace = null;
let restoring = null;       // { target, until }: Back's scroll, while the page grows

/* A swipe (utils/swipeBack.js) is about to click ‹ Back (mode "back") or
   a tab ("tab"): the page it goes to slides in from the side the finger
   came from (anim: "back" from the left, "forward" from the right), with
   no fading copy of the old page, which the finger has already moved off
   the screen. A tab keeps a tab's scroll (where it was left). seamless:
   a copy of the page it goes to was already showing in place (under the
   swipe), so the real one just takes its place, with no movement. */
export function noteSwipe(mode, anim, seamless = false) {
    tapped = { kind: mode === "tab" ? "tab" : "back", anim, seamless, at: performance.now(), swipe: true };
}

/* Told of every page change (not a page redrawing itself), before the new
   page is scrolled: { old (the old page's parts, gone from the page),
   left (which page that was, as placeOf), oldScroll (where it was
   scrolled), place (the new page) }. utils/pageCopies.js keeps copies. */
const swapListeners = [];
export function onPageSwap(fn) { swapListeners.push(fn); }

// Which page this is now (route + title), as page changes key it.
export function currentPlace() {
    const content = document.getElementById("app-content");
    return content ? placeOf(content) : "";
}

// Where a page will be scrolled when it's next shown by Back or a tab.
export function scrollFor(place) {
    return places.get(place) || 0;
}

export function initPageTransitions() {
    const content = document.getElementById("app-content");
    const scroller = document.getElementById("app-scroll");
    if (!content || !scroller || typeof content.animate !== "function") return;

    // Capture phase: noted before the button's own handler draws the page.
    document.addEventListener("click", function(e) {
        // Only a real tap: the haptic tap (utils/haptics.js) clicks a hidden label.
        const el = e.isTrusted && e.target instanceof Element ? e.target : null;
        if (!el) return;
        let kind = "forward";
        if (el.closest(".back-link, [data-nav='back']")) kind = "back";
        else if (el.closest("#bottom-nav")) kind = "tab";
        tapped = { kind, at: performance.now() };
    }, true);

    /* Where the old page was scrolled to. Read from scroll events, which
       arrive with the next frame: a page that scrolls to the top as it
       draws has already moved by the time the observer runs, but this
       still holds where the old page was. */
    lastScroll = scroller.scrollTop;
    scroller.addEventListener("scroll", function() { lastScroll = scroller.scrollTop; }, { passive: true });
    // A finger or wheel on the page: its own scrolling wins over a restore.
    for (const type of ["touchstart", "wheel", "pointerdown"]) {
        scroller.addEventListener(type, function() { restoring = null; }, { passive: true });
    }
    new ResizeObserver(function() {
        if (!restoring) return;
        if (performance.now() > restoring.until) { restoring = null; return; }
        scroller.scrollTop = restoring.target;
        if (scroller.scrollTop >= restoring.target - 1) restoring = null;
    }).observe(content);

    // Ready before the first tap rather than built during it.
    setTimeout(appStyles, 1000);

    lastScreen = screenOf(content);
    lastPlace = placeOf(content);
    // Empty at startup: the first page drawn counts as a change too.
    let swapping = content.children.length === 0;
    let removed = [];
    new MutationObserver(function(records) {
        // A new page removes the old one; a page adding to itself later
        // (a list arriving from the server) only adds. A page emptied first
        // and drawn after a wait counts once it has something in it.
        for (const r of records) {
            if (r.removedNodes.length === 0) continue;
            swapping = true;
            for (const n of r.removedNodes) if (n instanceof Element) removed.push(n);
        }
        if (!swapping || content.children.length === 0) return;
        const old = removed;
        swapping = false;
        removed = [];
        const screen = screenOf(content);
        const same = screen === lastScreen;
        lastScreen = screen;
        const place = placeOf(content);
        const left = lastPlace;
        lastPlace = place;
        if (same) return; // a page redrawing itself keeps its scroll
        const tap = tapped && performance.now() - tapped.at <= TAP_WINDOW_MS ? tapped : null;
        tapped = null;
        for (const fn of swapListeners) {
            try { fn({ old, left, oldScroll: lastScroll, place }); } catch (e) { /* a copy is only a nicety */ }
        }

        places.set(left, lastScroll);
        scrollTo(scroller, tap && tap.kind !== "forward" ? places.get(place) || 0 : 0);

        if (!tap || tap.seamless) return;
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!reduce && !tap.swipe) fadeOut(old, content, scroller, tap.kind);
        animateIn(content, tap.anim || tap.kind, reduce);
    }).observe(content, { childList: true });
}

/* The page's title: one marked [data-page-title] (the calendar's month,
   under the tab's own "Calendar"), else its first heading. */
function titleOf(content) {
    return content.querySelector("[data-page-title]") || content.querySelector("h1, h2, .page-title");
}

/* Which page this is: the route without its query or ids, plus the title.
   The title covers pages that don't record a route (the exercise picker,
   Create Workout, the live review), whose route is still the last page's. */
function screenOf(content) {
    const route = location.hash.split("?")[0].replace(/\d+/g, "#");
    const title = titleOf(content);
    return `${route}|${title ? title.textContent.trim() : ""}`;
}

/* Which page exactly, for its scroll: the full route (ids and all: each
   exercise's page is its own) plus the title, as for screenOf. */
function placeOf(content) {
    const title = titleOf(content);
    return `${location.hash}|${title ? title.textContent.trim() : ""}`;
}

// Scrolls the new page; if it isn't tall enough yet, again as it grows.
function scrollTo(scroller, target) {
    restoring = null;
    scroller.scrollTop = target;
    if (target > 0 && scroller.scrollTop < target - 1) {
        restoring = { target, until: performance.now() + RESTORE_FOR_MS };
    }
}

function animateIn(content, kind, reduce) {
    const slide = !reduce && kind !== "tab";
    const dx = kind === "back" ? -SLIDE_PX : SLIDE_PX;
    for (const child of content.children) {
        const move = slide && !holdsFixed(child);
        const frames = move
            ? [{ opacity: 0, transform: `translateX(${dx}px)` }, { opacity: 1, transform: "none" }]
            : [{ opacity: 0 }, { opacity: 1 }];
        child.animate(frames, { duration: move ? SLIDE_MS : FADE_MS, easing: EASE });
    }
}

/* The old page's ghost: copies of its parts (copies, so the old page's own
   code, still holding its elements, never reaches them), placed where the
   page sat before this change, fading out over the new one. */
function fadeOut(oldParts, content, scroller, kind) {
    if (ghost) ghost.remove();
    if (oldParts.length === 0) return;
    const layer = copyLayer(oldParts.map(copyOf), lastScroll);
    if (!layer) return;
    document.body.appendChild(layer);
    ghost = layer;

    const dx = kind === "tab" ? 0 : kind === "back" ? GHOST_PX : -GHOST_PX;
    const run = layer.animate(
        [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${dx}px)` }],
        { duration: GHOST_MS, easing: EASE_OUT, fill: "forwards" });
    run.onfinish = run.oncancel = function() {
        layer.remove();
        if (ghost === layer) ghost = null;
    };
}

/* A still copy of a page (its parts, already copied), drawn where the page
   sits on screen when scrolled to scrollTop, in a layer of its own
   (.page-ghost) that ignores taps. Not yet on the page; null when copies
   can't be drawn. Also the page under a swipe (utils/pageCopies.js). */
export function copyLayer(parts, scrollTop) {
    const content = document.getElementById("app-content");
    const scroller = document.getElementById("app-scroll");
    if (!content || !scroller) return null;
    const box = content.getBoundingClientRect();
    /* Where the page's content starts inside the scroller: its padding,
       not content's own top, which the NEW page can pull up (a pinned
       head's negative margin collapses through #app-content). The copy is
       absolutely placed, so the old page's first margin applies inside it
       just as it did on the page. */
    const topInScroller = parseFloat(getComputedStyle(scroller).paddingTop) || 0;

    const styles = appStyles();
    if (!styles || !document.body.attachShadow) return null;
    const layer = document.createElement("div");
    layer.className = "page-ghost";
    layer.setAttribute("aria-hidden", "true");
    layer.inert = true;
    const root = layer.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [styles];
    // Its own #app-content, so rules written for the page still apply.
    const sheet = document.createElement("div");
    sheet.id = "app-content";
    sheet.className = "page-ghost-sheet";
    sheet.style.top = `${topInScroller - scrollTop}px`;
    // The page's left edge as when not mid-swipe (#app-scroll moves then).
    sheet.style.left = `${box.left - scroller.getBoundingClientRect().left}px`;
    sheet.style.width = `${box.width}px`;
    for (const part of parts) sheet.appendChild(part);
    root.appendChild(sheet);
    return layer;
}

/* The app's CSS as one sheet a shadow root can use (built once; @imports
   flattened, as a constructed sheet can't hold them), plus the copy's own
   placing. */
let flatStyles;
function appStyles() {
    if (flatStyles !== undefined) return flatStyles;
    flatStyles = null;
    try {
        const text = [];
        const walk = rules => {
            for (const rule of rules) {
                if (rule instanceof CSSImportRule) { if (rule.styleSheet) walk(rule.styleSheet.cssRules); }
                else text.push(rule.cssText);
            }
        };
        for (const s of document.styleSheets) walk(s.cssRules);
        text.push("#app-content.page-ghost-sheet { position: absolute; margin: 0; padding-bottom: 0; }");
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(text.join("\n"));
        flatStyles = sheet;
    } catch (e) { /* no copy: the old page just goes */ }
    return flatStyles;
}

// A copy that looks the same: typed values aren't attributes, so copy them.
export function copyOf(el) {
    const copy = el.cloneNode(true);
    const from = el.querySelectorAll("input, textarea, select");
    const to = copy.querySelectorAll("input, textarea, select");
    for (let i = 0; i < from.length; i++) {
        if (from[i].type === "checkbox" || from[i].type === "radio") to[i].checked = from[i].checked;
        else to[i].value = from[i].value;
    }
    // Charts: a copied canvas starts blank, so draw it again.
    const canvasFrom = el.querySelectorAll("canvas");
    const canvasTo = copy.querySelectorAll("canvas");
    for (let i = 0; i < canvasFrom.length; i++) {
        try { canvasTo[i].getContext("2d").drawImage(canvasFrom[i], 0, 0); } catch (e) { /* stays blank */ }
    }
    return copy;
}

function holdsFixed(el) {
    if (getComputedStyle(el).position === "fixed") return true;
    for (const node of el.querySelectorAll("*")) {
        if (getComputedStyle(node).position === "fixed") return true;
    }
    return false;
}
