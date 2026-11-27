import { fetchExercise, fetchExercises, keptExercise, keptExercises } from "../api.js";
import { renderCustomToggle } from "../components/categoryPills.js";
import { CATEGORY_ORDER, MUSCLES } from "../config.js";
import { escapeHtml, formatCategoryLabel } from "../utils/format.js";
import { renderLibraryList, filterExercises } from "../components/libraryList.js";
import { clearNavGuard } from "../components/bottomNav.js";
import { pixelArt } from "../utils/pixelArt.js";
import { renderExercisePage } from "./exercisePage.js";
import { renderExerciseCreatePage } from "./exerciseEdit.js";
import { setRoute } from "../router.js";

/* What the library last showed (filters, search, Custom only), so coming
   back from an exercise or another tab returns to the same list, where it
   was scrolled (pageTransition.js keeps the scroll). */
let lastView = { filters: { category: "ALL", muscle: null, side: null, bodyweight: false }, query: "", customOnly: false };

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

/* The filters: one category, one muscle, one side (or any), bodyweight
   only or not. NO_FILTERS shows everything. */
const NO_FILTERS = { category: "ALL", muscle: null, side: null, bodyweight: false };
const SIDES = [["ONE", "One side"], ["BOTH", "Both sides"]];

function filtersOn(f) {
    return f.category !== "ALL" || f.muscle !== null || f.side !== null || f.bodyweight;
}

/* The Filters sheet, up from the bottom: Category, Muscle (smaller
   pills, there are 16), Sides and Availability; one pick in each section (picking the picked
   one unpicks it), the sections together. Every pick applies at once
   (onChange), the list behind it following, and it stays open until it's
   closed: "Show N exercises", a tap outside, the handle, a drag down or
   Esc. count(filters) is how many would show. */
function openFilterSheet(start, onChange, count) {
    let filters = { ...start };
    const backdrop = document.createElement("div");
    backdrop.className = "sheet-backdrop";
    backdrop.innerHTML = `
        <div class="sheet" role="dialog" aria-label="Filters">
            <button type="button" class="sheet-handle" aria-label="Close filters"></button>
            <div class="sheet-head">
                <h2 class="sheet-title">Filters</h2>
                <button type="button" class="sheet-clear" id="library-filter-clear">Clear</button>
            </div>
            <div class="sheet-body">
                <div class="section-label">Category</div>
                <div id="library-pill-row" class="sheet-pills" data-section="category"></div>
                <div class="section-label">Muscle</div>
                <div id="library-muscle-row" class="sheet-pills small" data-section="muscle"></div>
                <div class="section-label">Sides</div>
                <div id="library-side-row" class="sheet-pills" data-section="side"></div>
                <div class="section-label">Availability</div>
                <div id="library-avail-row" class="sheet-pills" data-section="bodyweight"></div>
            </div>
            <button type="button" class="sheet-show" id="library-filter-show"></button>
        </div>
    `;
    const sections = {
        category: CATEGORY_ORDER.map(c => [c, formatCategoryLabel(c)]),
        muscle: MUSCLES.map(m => [m, m]),
        side: SIDES,
        bodyweight: [[true, "Bodyweight only"]]
    };
    function draw() {
        for (const row of backdrop.querySelectorAll("[data-section]")) {
            const key = row.dataset.section;
            row.innerHTML = "";
            for (const [value, label] of sections[key]) {
                const pill = document.createElement("button");
                pill.type = "button";
                pill.className = "filter-pill" + (filters[key] === value ? " selected" : "");
                pill.textContent = label;
                pill.onclick = function() {
                    filters = { ...filters, [key]: filters[key] === value ? NO_FILTERS[key] : value };
                    changed();
                };
                row.appendChild(pill);
            }
        }
        backdrop.querySelector("#library-filter-clear").disabled = !filtersOn(filters);
        const n = count(filters);
        backdrop.querySelector("#library-filter-show").textContent =
            n === 0 ? "No exercises match" : `Show ${n} exercise${n === 1 ? "" : "s"}`;
    }
    function changed() {
        draw();
        onChange(filters);
    }
    draw();
    backdrop.querySelector("#library-filter-clear").onclick = function() {
        filters = { ...NO_FILTERS };
        changed();
    };
    backdrop.querySelector("#library-filter-show").onclick = function() { close(); };
    backdrop.querySelector(".sheet-handle").onclick = function() { close(); };
    backdrop.onclick = function(e) { if (e.target === backdrop) close(); };
    function onKey(e) { if (e.key === "Escape") close(); }
    document.addEventListener("keydown", onKey);
    document.body.appendChild(backdrop);
    const sheet = backdrop.querySelector(".sheet");
    const body = backdrop.querySelector(".sheet-body");
    sheet.classList.toggle("scrolls", body.scrollHeight > body.clientHeight + 1);
    requestAnimationFrame(function() { backdrop.classList.add("open"); });

    /* Dragged down from anywhere on it, it follows the finger; let go far
       enough down (or flicked down) and it closes as it was, else it
       springs back. A drag never counts as a tap on a pill. */
    let drag = null;
    sheet.addEventListener("pointerdown", function(e) {
        if (closed || (e.pointerType === "mouse" && e.button !== 0)) return;
        // A body too tall to fit scrolls instead; then only the top drags.
        if (sheet.classList.contains("scrolls") && e.target.closest(".sheet-body")) return;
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
        const done = function() { backdrop.remove(); };
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) done();
        else setTimeout(done, 220);
    }
}

// As it was left (lastView); view changes some of it ({ filters, query, customOnly }).
export async function renderExerciseLibrary(view) {
    const shown = { ...lastView, ...(view || {}) };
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

    let filters = { ...NO_FILTERS, ...shown.filters };
    let customOnly = !!shown.customOnly;

    document.getElementById("library-create-btn").onclick = function() {
        renderExerciseCreatePage({
            category: filters.category,
            onCancel: function() { renderExerciseLibrary(); },
            // Shown in its category, whatever else was filtered.
            onCreated: function(created) {
                renderExerciseLibrary({ filters: { ...NO_FILTERS, category: created.category }, query: "" });
            }
        });
    };

    // As last loaded this session, at once (then refreshed below), else wait for it.
    const kept = keptExercises();
    let exercises = kept !== undefined ? kept : await fetchExercises();
    const groupsContainer = document.getElementById("library-groups");
    // Left for another page (Create Exercise) while the list loaded.
    if (!groupsContainer) return;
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
            onBack: function() { renderExerciseLibrary(); }
        });
    }

    const search = document.getElementById("library-search");
    search.value = shown.query || "";
    function renderList() {
        lastView = { filters, query: search.value, customOnly };
        search.placeholder = `Search ${exercises.length} exercises`;
        renderLibraryList(groupsContainer, exercises, filters.category, onRowClick, search.value, customOnly, filters);
    }
    // What's picked: a dot on the sliders, and a chip each that unpicks it.
    function drawChips() {
        const on = filtersOn(filters);
        filterBtn.querySelector(".filter-btn-dot").hidden = !on;
        filterBtn.classList.toggle("on", on);
        activeFilters.hidden = !on;
        activeFilters.innerHTML = "";
        const chips = [
            filters.category !== "ALL" && [formatCategoryLabel(filters.category), { category: "ALL" }],
            filters.muscle !== null && [filters.muscle, { muscle: null }],
            filters.side !== null && [SIDES.find(x => x[0] === filters.side)[1], { side: null }],
            filters.bodyweight && ["Bodyweight only", { bodyweight: false }]
        ].filter(Boolean);
        for (const [label, off] of chips) {
            const chip = document.createElement("button");
            chip.type = "button";
            chip.className = "filter-chip";
            chip.setAttribute("aria-label", `Remove filter ${label}`);
            chip.innerHTML = `${escapeHtml(label)}<span aria-hidden="true">&#10005;</span>`;
            chip.onclick = function() { pick({ ...filters, ...off }); };
            activeFilters.appendChild(chip);
        }
    }
    function rerender() {
        drawChips();
        filterBtn.onclick = function() {
            openFilterSheet(filters, pick, function(f) {
                return filterExercises(exercises, f.category, search.value, customOnly, f).length;
            });
        };
        renderCustomToggle(toggleButton, customNote, customOnly, function(on) {
            customOnly = on;
            rerender();
        });
        renderList();
    }
    function pick(next) {
        filters = next;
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
