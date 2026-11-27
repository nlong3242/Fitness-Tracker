import { fetchExercise, fetchExercises, keptExercise, keptExercises } from "../api.js";
import { renderCustomToggle } from "../components/categoryPills.js";
import { CATEGORY_ORDER } from "../config.js";
import { formatCategoryLabel } from "../utils/format.js";
import { renderLibraryList } from "../components/libraryList.js";
import { clearNavGuard } from "../components/bottomNav.js";
import { pixelArt } from "../utils/pixelArt.js";
import { renderExercisePage } from "./exercisePage.js";
import { renderExerciseCreatePage } from "./exerciseEdit.js";
import { setRoute } from "../router.js";

// initialQuery and initialCustomOnly: the search and the Custom only switch
// to keep when coming back from an exercise.
/* What the library last showed (category, search, Custom only), so coming
   back from another tab returns to the same list, where it was scrolled
   (pageTransition.js keeps the scroll). */
let lastView = { category: "ALL", query: "", customOnly: false };

const SEARCH_ICON = pixelArt([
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
const FILTER_ICON = pixelArt([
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

/* The Filters sheet, up from the bottom: the categories as pills, one
   picked at a time (picking the picked one, or Clear, shows them all).
   A pick applies and closes it; a tap outside, the handle or Esc closes
   it as it was. */
function openFilterSheet(selected, onPick) {
    const backdrop = document.createElement("div");
    backdrop.className = "sheet-backdrop";
    backdrop.innerHTML = `
        <div class="sheet" role="dialog" aria-label="Filters">
            <button type="button" class="sheet-handle" aria-label="Close filters"></button>
            <div class="sheet-head">
                <h2 class="sheet-title">Filters</h2>
                <button type="button" class="sheet-clear" id="library-filter-clear">Clear</button>
            </div>
            <div class="section-label">Category</div>
            <div id="library-pill-row" class="sheet-pills"></div>
        </div>
    `;
    const pills = backdrop.querySelector("#library-pill-row");
    for (const cat of CATEGORY_ORDER) {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "filter-pill" + (cat === selected ? " selected" : "");
        pill.textContent = formatCategoryLabel(cat);
        pill.onclick = function() { close(cat === selected ? "ALL" : cat); };
        pills.appendChild(pill);
    }
    const clear = backdrop.querySelector("#library-filter-clear");
    clear.disabled = selected === "ALL";
    clear.onclick = function() { close("ALL"); };
    backdrop.querySelector(".sheet-handle").onclick = function() { close(null); };
    backdrop.onclick = function(e) { if (e.target === backdrop) close(null); };
    function onKey(e) { if (e.key === "Escape") close(null); }
    document.addEventListener("keydown", onKey);
    document.body.appendChild(backdrop);
    requestAnimationFrame(function() { backdrop.classList.add("open"); });

    /* Dragged down from anywhere on it, it follows the finger; let go far
       enough down (or flicked down) and it closes as it was, else it
       springs back. A drag never counts as a tap on a pill. */
    const sheet = backdrop.querySelector(".sheet");
    let drag = null;
    sheet.addEventListener("pointerdown", function(e) {
        if (closed || (e.pointerType === "mouse" && e.button !== 0)) return;
        drag = { id: e.pointerId, y: e.clientY, moved: false, dy: 0, lastY: e.clientY, lastT: e.timeStamp, speed: 0 };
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
        const dt = Math.max(1, e.timeStamp - drag.lastT);
        drag.speed = (e.clientY - drag.lastY) / dt;
        drag.lastY = e.clientY;
        drag.lastT = e.timeStamp;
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
        if (e.type !== "pointercancel" && (ended.dy > Math.min(90, sheet.offsetHeight / 3) || ended.speed > 0.5)) {
            close(null);
        } else {
            sheet.style.transform = "";
        }
    }
    sheet.addEventListener("pointerup", endDrag);
    sheet.addEventListener("pointercancel", endDrag);

    let closed = false;
    function close(pick) {
        if (closed) return;
        closed = true;
        document.removeEventListener("keydown", onKey);
        // From wherever a drag left it, down and out.
        sheet.style.transition = "";
        sheet.style.transform = "";
        backdrop.classList.remove("open");
        const done = function() { backdrop.remove(); };
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) done();
        else setTimeout(done, 220);
        if (pick !== null) onPick(pick);
    }
}

export async function renderExerciseLibrary(initialCategory, initialQuery, initialCustomOnly) {
    // From the tab (no arguments): as it was left.
    if (arguments.length === 0) {
        initialCategory = lastView.category;
        initialQuery = lastView.query;
        initialCustomOnly = lastView.customOnly;
    }
    clearNavGuard();
    setRoute("#/exercises");
    const container = document.getElementById("app-content");
    // A main tab: no Back (the tab bar is the way out); Create floats
    // over the list, just above the tab bar.
    container.innerHTML = `
        <header class="tab-head">
            <h1 class="tab-title">Exercises</h1>
        </header>
        <div class="library-searchbar">
            <label class="search-box">${SEARCH_ICON}<input type="search" id="library-search" class="search-box-input" placeholder="Search exercises"
                   autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></label>
            <button type="button" class="filter-btn" id="library-filter-btn" aria-label="Filters" aria-haspopup="dialog">${FILTER_ICON}<span class="filter-btn-dot" hidden></span></button>
            <button type="button" class="btn-secondary eye-btn" id="library-eye-btn" aria-label="Hide built-in exercises"></button>
        </div>
        <p class="custom-only-note" id="library-custom-note" hidden>Showing your Custom exercises only.</p>
        <div class="active-filters" id="library-active-filters" hidden></div>
        <div id="library-groups" class="library-open"></div>
        <button type="button" class="floating-btn" id="library-create-btn">Create Exercise</button>
    `;

    let selectedCategory = initialCategory || "ALL";
    let customOnly = !!initialCustomOnly;

    document.getElementById("library-create-btn").onclick = function() {
        renderExerciseCreatePage({
            category: selectedCategory,
            onCancel: function() { renderExerciseLibrary(selectedCategory, search.value, customOnly); },
            onCreated: function(created) { renderExerciseLibrary(created.category, "", customOnly); }
        });
    };

    // As last loaded this session, at once (then refreshed below), else wait for it.
    const kept = keptExercises();
    let exercises = kept !== undefined ? kept : await fetchExercises();
    const groupsContainer = document.getElementById("library-groups");
    const filterBtn = document.getElementById("library-filter-btn");
    const activeFilters = document.getElementById("library-active-filters");
    const toggleButton = document.getElementById("library-eye-btn");
    const customNote = document.getElementById("library-custom-note");

    /* The list only has names and categories; the page needs the rest.
       Asked for as a finger lands on the row, so most of the wait is over
       by the time it lifts; one opened earlier this session opens at once. */
    const loading = new Map();
    function load(id) {
        if (!loading.has(id)) {
            // Only while under way: once in, it's kept (keptExercise) until something changes.
            loading.set(id, fetchExercise(id).finally(function() { loading.delete(id); }));
        }
        return loading.get(id);
    }
    groupsContainer.addEventListener("pointerdown", function(e) {
        const row = e.target.closest(".library-row");
        if (row && keptExercise(Number(row.dataset.id)) === undefined) load(Number(row.dataset.id)).catch(function() {});
    });
    async function onRowClick(row) {
        let exercise = keptExercise(row.id);
        if (exercise === undefined) {
            try {
                // Under way since the press, else asked for now.
                exercise = await load(row.id);
            } catch (e) {
                return;   // offline or gone: stay on the list
            }
        }
        renderExercisePage(exercise, {
            routeFor: id => `#/exercises/${id}`,
            onBack: function() { renderExerciseLibrary(selectedCategory, search.value, customOnly); }
        });
    }

    const search = document.getElementById("library-search");
    search.value = initialQuery || "";
    function renderList() {
        lastView = { category: selectedCategory, query: search.value, customOnly };
        search.placeholder = `Search ${exercises.length} exercises`;
        renderLibraryList(groupsContainer, exercises, selectedCategory, onRowClick, search.value, customOnly);
    }
    function rerender() {
        // The picked category: a dot on the sliders and a chip that clears it.
        const filtered = selectedCategory !== "ALL";
        filterBtn.querySelector(".filter-btn-dot").hidden = !filtered;
        filterBtn.classList.toggle("on", filtered);
        activeFilters.hidden = !filtered;
        activeFilters.innerHTML = filtered
            ? `<button type="button" class="filter-chip" aria-label="Show all categories">${formatCategoryLabel(selectedCategory)}<span aria-hidden="true">&#10005;</span></button>`
            : "";
        if (filtered) activeFilters.firstChild.onclick = function() { pick("ALL"); };
        filterBtn.onclick = function() { openFilterSheet(selectedCategory, pick); };
        renderCustomToggle(toggleButton, customNote, customOnly, function(on) {
            customOnly = on;
            rerender();
        });
        renderList();
    }
    function pick(cat) {
        selectedCategory = cat;
        rerender();
    }
    search.oninput = renderList;
    // Return/Search on the keyboard just puts it away.
    search.onkeydown = function(e) { if (e.key === "Enter") search.blur(); };
    rerender();

    if (kept !== undefined) {
        fetchExercises().then(function(fresh) {
            if (!groupsContainer.isConnected || JSON.stringify(fresh) === JSON.stringify(exercises)) return;
            exercises = fresh;
            renderList();
        }).catch(function() { /* keep what's shown */ });
    }
}
