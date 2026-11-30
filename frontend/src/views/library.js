import { fetchExercise, fetchExercises, keptExercise, keptExercises } from "../api.js";
import { renderCustomToggle } from "../components/categoryPills.js";
import { renderLibraryList } from "../components/libraryList.js";
import { clearNavGuard } from "../components/bottomNav.js";
import { SEARCH_ICON, FILTER_ICON } from "../components/filterSheet.js";
import { NO_FILTERS, normalizeFilters, oneCategory, drawFilterChips, openExerciseFilters } from "../components/exerciseFilters.js";
import { renderExercisePage } from "./exercisePage.js";
import { renderExerciseCreatePage } from "./exerciseEdit.js";
import { setRoute } from "../router.js";
import { alignPinnedHead } from "../utils/pageStrip.js";

/* What the library last showed (filters, search, Custom only), so coming
   back from an exercise or another tab returns to the same list, where it
   was scrolled (pageTransition.js keeps the scroll). */
let lastView = { filters: { category: [], muscle: [], type: null, logType: [], side: null, bodyweight: false }, query: "", customOnly: false };

// As it was left (lastView); view changes some of it ({ filters, query, customOnly }).
export async function renderExerciseLibrary(view) {
    const shown = { ...lastView, ...(view || {}) };
    clearNavGuard();
    setRoute("#/exercises");
    const container = document.getElementById("app-content");
    // A main tab: no Back (the tab bar is the way out). The top is pinned
    // (layout/page.css .pinned-head) and only the list scrolls under it.
    container.innerHTML = `
        <div class="pinned-head">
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
        <button type="button" class="dashed-add-btn pinned-create-btn" id="library-create-btn">+ Create Exercise</button>
        </div>
        <div id="library-groups" class="library-open"></div>
    `;
    alignPinnedHead(container.querySelector(".pinned-head"));

    let filters = normalizeFilters(shown.filters);
    let customOnly = !!shown.customOnly;

    document.getElementById("library-create-btn").onclick = function() {
        renderExerciseCreatePage({
            category: oneCategory(filters),
            onCancel: function() { renderExerciseLibrary(); },
            // Shown in its category, whatever else was filtered.
            onCreated: function(created) {
                renderExerciseLibrary({ filters: { ...NO_FILTERS, category: [created.category] }, query: "" });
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
    function rerender() {
        drawFilterChips(filterBtn, activeFilters, filters, pick);
        filterBtn.onclick = function() {
            openExerciseFilters({ idPrefix: "library", filters, exercises, query: search.value, customOnly, onChange: pick });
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
