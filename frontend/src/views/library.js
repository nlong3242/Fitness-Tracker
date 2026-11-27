import { fetchExercise, fetchExercises, keptExercise, keptExercises } from "../api.js";
import { renderCategoryPillRow, renderCustomToggle } from "../components/categoryPills.js";
import { renderLibraryList } from "../components/libraryList.js";
import { setActiveTab, clearNavGuard } from "../components/bottomNav.js";
import { renderExercisePage } from "./exercisePage.js";
import { renderExerciseCreatePage } from "./exerciseEdit.js";
import { setRoute } from "../router.js";

// initialQuery and initialCustomOnly: the search and the Custom only switch
// to keep when coming back from an exercise.
/* What the library last showed (category, search, Custom only), so coming
   back from another tab returns to the same list, where it was scrolled
   (pageTransition.js keeps the scroll). */
let lastView = { category: "ALL", query: "", customOnly: false };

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
    container.innerHTML = `
        <div class="page-actions page-top">
            <button type="button" class="back-link" id="library-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Back</button>
        </div>
        <h2 class="page-title">Exercise Library</h2>
        <div class="page-actions">
            <button id="library-create-btn">Create Exercise</button>
            <button type="button" class="btn-secondary eye-btn" id="library-eye-btn" aria-label="Hide built-in exercises"></button>
        </div>
        <input type="search" id="library-search" class="library-search" placeholder="Search exercises"
               autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">
        <p class="custom-only-note" id="library-custom-note" hidden>Showing your Custom exercises only.</p>
        <div id="library-pill-row" class="library-pill-row"></div>
        <div id="library-groups"></div>
    `;

    let selectedCategory = initialCategory || "ALL";
    let customOnly = !!initialCustomOnly;

    document.getElementById("library-back-btn").onclick = function() { setActiveTab("home"); };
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
    const pillContainer = document.getElementById("library-pill-row");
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
        renderLibraryList(groupsContainer, exercises, selectedCategory, onRowClick, search.value, customOnly);
    }
    function rerender() {
        renderCategoryPillRow(pillContainer, selectedCategory, function(cat) {
            selectedCategory = cat;
            rerender();
        });
        renderCustomToggle(toggleButton, customNote, customOnly, function(on) {
            customOnly = on;
            rerender();
        });
        renderList();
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
