/* Copies of pages, drawn under a swipe (utils/swipeBack.js) so the page
   being swiped away uncovers the one it goes to, as on iPhone.

   - Pages you went into: while the app is open, a copy of each page you
     left by opening another (Home under Settings, Settings under Timers…),
     a stack that follows Back. Coming back to a page in it (by Back, or a
     Save that returns there) drops everything above it; a tab clears it.
   - The four tabs: a copy of each, saved on the phone when you leave it
     (and when the app goes to the background), so a swipe between tabs
     shows the real tab even right after the app opens. Saved under
     fitness.* keys, so logging out removes them with the rest (and none is
   saved once logged out).
   - A tab never seen on this phone: a placeholder (its title and blank
     card shapes) until it has been.

   A copy is a still picture from when it was taken: the real page draws
   over it a moment later with what's true now.

   The page's inline styles can't be saved as HTML (the CSP only allows
   styles set from code), so they're saved beside it and set again. */
import { onPageSwap, copyOf, copyLayer, scrollFor } from "./pageTransition.js";
import { getToken } from "../auth.js";
import { KEYS, readJson } from "./storage.js";

const TAB_KEY = KEYS.tabCopyPrefix;
const TAB_NAMES = ["home", "workouts", "calendar", "exercises"];
const TAB_TITLES = { home: "Tsu2Track", workouts: "Workouts", calendar: "Calendar", exercises: "Exercises" };
const MAX_STACK = 12;
const SAVE_AFTER_MS = 400;

let stack = [];               // [{ place, parts, scroll }], the page Back goes to last
let tabShowing = null;        // the tab whose own page is showing, if one is
const tabCopies = new Map();  // tab → { place, parts, scroll }, this session's

export function initPageCopies() {
    tabShowing = tabOnScreen();
    onPageSwap(function({ old, left, oldScroll, place }) {
        const leftTab = tabShowing;
        tabShowing = tabOnScreen();
        if (old.length === 0) return;
        if (leftTab) keepTab(leftTab, old, left, oldScroll);
        if (tabShowing) { stack = []; return; }
        const back = stack.findIndex(e => e.place === place);
        if (back >= 0) { stack.length = back; return; }
        stack.push({ place: left, parts: old.map(copyOf), scroll: oldScroll });
        if (stack.length > MAX_STACK) stack.shift();
    });
    // The tab showing, saved as the app goes to the background.
    document.addEventListener("visibilitychange", function() {
        if (document.visibilityState !== "hidden" || !tabShowing) return;
        const content = document.getElementById("app-content");
        const scroller = document.getElementById("app-scroll");
        if (!content || content.children.length === 0) return;
        saveTab(tabShowing, [...content.children].map(copyOf), placeNow(), scroller ? scroller.scrollTop : 0);
    });
}

/* What to draw under a swipe: { layer, real } for Back (mode "back") or a
   tab's name. real: a copy of the page itself (else a placeholder, or
   nothing to show). layer is null when there's nothing. */
export function copyUnder(target) {
    const entry = target === "back" ? stack[stack.length - 1] : tabCopy(target);
    if (entry) {
        const layer = copyLayer(entry.parts.map(n => n.cloneNode(true)), target === "back" ? entry.scroll : scrollFor(entry.place));
        if (layer) return { layer, real: true };
    }
    if (target !== "back" && TAB_NAMES.includes(target)) {
        return { layer: copyLayer(placeholder(target), 0), real: false };
    }
    return { layer: null, real: false };
}

// --- The tabs ---

// Which tab's own page is showing: the tab bar's lit one, if the page is it.
function tabOnScreen() {
    const content = document.getElementById("app-content");
    if (!content || document.body.classList.contains("nav-hidden") || content.querySelector(".task-flow")) return null;
    const active = document.querySelector("#bottom-nav .nav-tab.active");
    return active && TAB_NAMES.includes(active.dataset.tab) ? active.dataset.tab : null;
}

function placeNow() {
    const content = document.getElementById("app-content");
    const title = content && (content.querySelector("[data-page-title]") || content.querySelector("h1, h2, .page-title"));
    return `${location.hash}|${title ? title.textContent.trim() : ""}`;
}

function keepTab(tab, old, place, scroll) {
    const parts = old.map(copyOf);
    tabCopies.set(tab, { place, parts, scroll });
    // Saved a moment later, off the page change itself.
    setTimeout(function() { saveTab(tab, parts, place, scroll); }, SAVE_AFTER_MS);
}

function tabCopy(tab) {
    if (tabCopies.has(tab)) return tabCopies.get(tab);
    const saved = loadTab(tab);
    if (saved) tabCopies.set(tab, saved);
    return saved;
}

function saveTab(tab, parts, place, scroll) {
    // Logged out meanwhile (the delay): nothing of the account may stay.
    if (!getToken() || document.querySelector(".auth-screen")) return;
    try {
        const styles = [];
        const html = parts.map(function(part) {
            const copy = part.cloneNode(true);
            const all = [copy, ...copy.querySelectorAll("*")];
            all.forEach(function(el, i) {
                if (el.hasAttribute("style")) {
                    styles.push([htmlIndex(parts, part, i), el.getAttribute("style")]);
                    el.removeAttribute("style");
                }
            });
            // Typed values aren't in the HTML: put them in as attributes.
            const from = [part, ...part.querySelectorAll("input, textarea")].filter(e => e.matches("input, textarea"));
            const to = [copy, ...copy.querySelectorAll("input, textarea")].filter(e => e.matches("input, textarea"));
            from.forEach(function(f, i) {
                if (f.type === "checkbox" || f.type === "radio") { if (f.checked) to[i].setAttribute("checked", ""); }
                else if (f.tagName === "TEXTAREA") to[i].textContent = f.value;
                else to[i].setAttribute("value", f.value);
            });
            return copy.outerHTML;
        }).join("");
        localStorage.setItem(TAB_KEY + tab, JSON.stringify({ place, scroll, html, styles }));
    } catch (e) { /* full or refused: this session's copy only */ }
}

// Where an element is among all the parts' elements, in document order.
function htmlIndex(parts, part, i) {
    let n = 0;
    for (const p of parts) {
        if (p === part) return n + i;
        n += 1 + p.querySelectorAll("*").length;
    }
    return n + i;
}

function loadTab(tab) {
    try {
        const saved = readJson(TAB_KEY + tab);
        if (!saved || typeof saved.html !== "string") return null;
        const template = document.createElement("template");
        template.innerHTML = saved.html;
        const parts = [...template.content.children];
        const all = parts.flatMap(p => [p, ...p.querySelectorAll("*")]);
        for (const [index, css] of saved.styles || []) {
            if (all[index]) all[index].style.cssText = css;
        }
        return { place: saved.place, parts, scroll: saved.scroll || 0 };
    } catch (e) {
        return null;
    }
}

// A tab not seen yet: its title, and blank cards where its content goes.
function placeholder(tab) {
    const wrap = document.createElement("div");
    wrap.className = "copy-placeholder";
    const title = document.createElement("h2");
    title.className = "page-title";
    title.textContent = TAB_TITLES[tab];
    wrap.appendChild(title);
    const shapes = tab === "home" ? ["strip", "card tall", "pair", "row", "row"]
        : tab === "calendar" ? ["card month", "row", "row"]
        : ["bar", "row", "row", "row", "row", "row"];
    for (const shape of shapes) {
        const el = document.createElement("div");
        el.className = `copy-shape ${shape}`;
        wrap.appendChild(el);
    }
    return [wrap];
}
