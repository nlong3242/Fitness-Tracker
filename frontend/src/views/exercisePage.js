import { deleteExercise, assertGone } from "../api.js";
import { resetExercise } from "../components/resetExercise.js";
import { createMoreButton } from "../components/actionMenu.js";
import { clearNavGuard } from "../components/bottomNav.js";
import { renderExerciseHistory } from "../components/exerciseHistory.js";
import { exerciseOverviewHtml, fillOverviewStats } from "../components/exerciseOverview.js";
import { showConfirmModal, showNoticeModal } from "../components/modals.js";
import { escapeHtml } from "../utils/format.js";
import { setRoute } from "../router.js";
import { alignPinnedHead } from "../utils/pageStrip.js";
import { editExercise } from "./exerciseEdit.js";
import { editPastSession } from "./editSession.js";
import { viewSessionSummary, sessionSummaryRoute } from "./summary.js";

/* An exercise's page, opened from the Exercises tab or a workout's page:
   read-only, with Overview (cues and details) and History tabs (a session
   there opens that workout for editing, on this exercise). From the
   Exercises tab, its ⋮ has Edit (the edit page, editExercise), Reset
   (deletes its history) and, for a Custom exercise, Delete; from a workout, those are in the workout
   page's ⋮ menu (Edit, Remove), so there's no ⋮ here.

   opts:
     routeFor(id) - this page's hash route for an exercise id (router.js);
                    "/history" is added for the History tab
     tab          - "overview" (default) or "history"
     onBack()     - back to where it was opened from
     workout      - { id, name } when opened from a workout's page
     onDone()     - the edit page's way back, if not this page (see
                    renderExerciseEditPage) */
export function renderExercisePage(exercise, opts) {
    clearNavGuard();
    let tab = opts.tab === "history" ? "history" : "overview";
    const container = document.getElementById("app-content");
    // No tab bar here (bottom-nav.css .task-flow): ‹ Back is the way out.
    // Back, the name and the tabs stay put (layout/page.css .pinned-head);
    // the tab's contents scroll under them.
    container.innerHTML = `
        <div class="pinned-head exp-head">
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="exp-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Back</button>
        </div>
        <h2 class="exh-page-title">${escapeHtml(exercise.name)}</h2>
        <div class="exp-tabs tab-switch" role="tablist">
            <button type="button" class="tab-switch-btn" data-tab="overview" role="tab">Overview</button>
            <button type="button" class="tab-switch-btn" data-tab="history" role="tab">History</button>
        </div>
        </div>
        <div class="exh-page-panel" id="exp-body"></div>
    `;
    alignPinnedHead(container.querySelector(".pinned-head"));
    document.getElementById("app-scroll").scrollTo(0, 0);

    function showTab(next) {
        tab = next;
        setRoute(opts.routeFor(exercise.id) + (tab === "history" ? "/history" : ""));
        for (const b of container.querySelectorAll(".exp-tabs .tab-switch-btn")) {
            const on = b.dataset.tab === tab;
            b.classList.toggle("selected", on);
            b.setAttribute("aria-selected", String(on));
        }
        const body = document.getElementById("exp-body");
        // The Overview sits on the page itself; History keeps its card.
        body.classList.toggle("exp-body-open", tab === "overview");
        if (tab === "history") {
            renderExerciseHistory(body, exercise.id, {
                onOpenSession: function(session) { openSession(exercise, opts, session); }
            });
        } else {
            body.innerHTML = exerciseOverviewHtml(exercise, { stats: true });
            fillOverviewStats(body, exercise.id);
        }
    }
    for (const b of container.querySelectorAll(".exp-tabs .tab-switch-btn")) {
        b.onclick = function() { showTab(b.dataset.tab); };
    }
    showTab(tab);

    document.getElementById("exp-back-btn").onclick = function() { opts.onBack(); };

    if (!opts.workout) {
        const more = createMoreButton(`Options for ${exercise.name}`, function() {
            return exerciseMenu(exercise, opts);
        });
        more.classList.add("more-btn-bare");
        container.querySelector(".page-top").appendChild(more);
    }
}

/* A History tab session: the editing page on this exercise, for that
   workout. Back returns to the History tab; Next past the last exercise
   shows the workout's summary, whose Back also returns here. Both routes
   carry "back" so a reload keeps that (router.js). */
async function openSession(exercise, opts, session) {
    const backRoute = opts.routeFor(exercise.id).slice(2) + "/history";
    const history = function() { renderExercisePage(exercise, { ...opts, tab: "history" }); };
    const summary = function() {
        return viewSessionSummary(session.workoutId, session.sessionId, session.date, history,
            sessionSummaryRoute(session.workoutId, session.sessionId, session.date) + `&back=${backRoute}`);
    };
    const opened = await editPastSession(session.workoutId, session.sessionId, session.date,
        { exerciseId: exercise.id, onBack: history, onDone: summary, onGone: history, backRoute });
    if (!opened) history();   // deleted meanwhile: the list without it
}

// Built-ins can't be deleted (Edit offers a Custom copy instead), but
// their history can be reset (it's only this account's).
function exerciseMenu(exercise, opts) {
    return [
        { label: "Edit exercise", onSelect: function() { editExercise(exercise, { ...opts, tab: "overview" }); } },
        { label: "Reset exercise", danger: true, onSelect: async function() {
            // then the (empty) History tab
            if (await resetExercise(exercise)) renderExercisePage(exercise, { ...opts, tab: "history" });
        } },
        ...(exercise.builtIn ? [] : [{ label: "Delete exercise", danger: true, onSelect: function() { removeExercise(exercise, opts); } }])
    ];
}

async function removeExercise(exercise, opts) {
    if (!(await showConfirmModal(`Delete "${exercise.name}" permanently?`, "Delete"))) return;
    try {
        assertGone(await deleteExercise(exercise.id));
    } catch (e) {
        await showNoticeModal("Couldn't delete it. Check your connection and try again.");
        return;
    }
    opts.onBack();
}
