import { state, findWorkout } from "../state.js";
import { fetchStartData, saveRepeatDay, deleteSet, deleteSession, fetchSessionSets, ApiError } from "../api.js";
import { deleteSetVideos } from "../utils/setVideo.js";
import { showConfirmModal, showNoticeModal } from "../components/modals.js";
import { createMoreButton } from "../components/actionMenu.js";
import { setHints, appendExerciseCard, loggedSetsGo } from "../components/exerciseCard.js";
import { loadLastVideos } from "../utils/lastVideos.js";
import { createInputRow, settleSaves } from "../components/setInputRow.js";
import { updateHeaderVisibility, renumberSetRows } from "../components/setRows.js";
import { attachLongPressDrag } from "../utils/dragDrop.js";
import { clearNavGuard, setNavVisible, highlightTab, setActiveTab } from "../components/bottomNav.js";
import { abandonSession, touchActivity, workoutPlanId, openSession, adoptSession, askAboutOther } from "../session.js";

import { loadDrafts, clearDrafts, sideKey, dropExerciseDrafts, loadLiveExercises, saveLiveExercises } from "../drafts.js";
import { renderMultiSelectExercisePicker } from "./exercisePicker.js";
import { renderWorkouts } from "./workouts.js";
import { renderFinishReview } from "./finishReview.js";
import { finishWorkout, endLocalWorkout } from "./finishWorkout.js";
import { alignPinnedHead } from "../utils/pageStrip.js";
import { setRoute } from "../utils/routes.js";
import { resetExercise } from "../components/resetExercise.js";
import { resetWorkout } from "../components/resetWorkout.js";
import { lastLoggedExerciseId } from "../components/resumeWorkout.js";
import { escapeHtml, exerciseInitials } from "../utils/format.js";
import { mountRestTimer, closeRestPanel } from "../components/restTimer.js";
import { resumeSetTimer } from "../components/setTimer.js";
import { mountWorkoutStopwatch } from "../components/workoutStopwatch.js";
import { BACK_GLYPH, backLinkHtml } from "../components/backLink.js";
import { showLiveCard, liveCardFromPage } from "../utils/liveActivity.js";

/* One exercise visible at a time. The full set of .exercise-card divs is
   built upfront and inserted into #exercise-cards; only the one with the
   .active class is displayed. Navigation (prev/next/reorder) toggles which
   card is active — never rebuilds — so unsaved set inputs, the .saved class
   on logged sets, and notes drafts all survive page navigation.

   currentIndex tracks position in workout.exercises. After a reorder we
   look up the current exercise by reference (not by old index) so the user
   stays on the same exercise even when its position changed. */
let startPending = false;

// A stalled connection gets a message rather than a Start that does nothing.
const START_LIMIT_MS = 15000;

function withinStartLimit(promise) {
    let timer;
    const limit = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Start timed out")), START_LIMIT_MS);
    });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

/* Everything before the page is built. Returns null if the start was called
   off (the other workout was kept, or something failed or took too long). The
   tapped button says "Starting…" meanwhile and goes back if the start fails. */
async function prepareStart(workoutId, options) {
    const schedule = options && options.schedule ? options.schedule : null;
    const button = options && options.button ? options.button : null;
    const workout = findWorkout(workoutId);

    // Only one workout can be in progress; starting another discards it.
    const discardOther = state.currentSessionId !== null && state.currentWorkoutId !== workoutId;
    if (discardOther) {
        const other = findWorkout(state.currentWorkoutId);
        const confirmed = await showConfirmModal(
            `"${other ? other.name : "Another workout"}" is still in progress. Discard it and start "${workout.name}"?`,
            "Discard & start"
        );
        if (!confirmed) return null;
    }

    const buttonHtml = button ? button.innerHTML : "";
    if (button) {
        button.textContent = "Starting…";
        button.disabled = true;
    }
    try {
        if (discardOther) {
            try {
                await withinStartLimit(abandonSession());
            } catch (e) {
                await showNoticeModal("Couldn't discard the other workout. Check your connection and try again.");
                return null;
            }
        }

        // Started from a plan: that one. Otherwise (Resume, a reload, the
        // workout list) the plan this workout in progress came from, if any.
        let scheduledWorkoutId = schedule ? schedule.id : workoutPlanId(workout.id);
        // Not resuming: the session is made now, so the workout is in
        // progress on the server from Start, with or without sets.
        let resumeSessionId = state.currentSessionId;
        // Exercises added, replaced or removed earlier in this workout.
        const live = loadLiveExercises(workout.id);
        const fetchData = function(sessionId) {
            return fetchStartData(workout.id, live ? live.ids : null, sessionId);
        };
        /* One request for the page beside making the session (after saving
           a repeat day's plan, whose id it keeps): the exercises, today's
           list, last time's sets, where the others were last done, and when
           resuming the sets logged. */
        let data;
        let opened = null;
        try {
            const planned = schedule && scheduledWorkoutId === null ? saveRepeatDay(schedule) : Promise.resolve(scheduledWorkoutId);
            const [planId, startData] = await withinStartLimit(Promise.all([
                planned.then(function(planId) {
                    if (resumeSessionId !== null) return planId;
                    return openSession(workout.id, Date.now(), planId).then(function(o) {
                        opened = o;
                        return planId;
                    });
                }),
                fetchData(resumeSessionId)
            ]));
            scheduledWorkoutId = planId;
            data = startData;
        } catch (e) {
            // Made, but the page's data didn't come: it's in progress all the
            // same (Home offers Resume). One made after this gave up is taken
            // up by the next Start of it (openSession).
            if (opened && opened.session) adoptSession(opened.session);
            await showNoticeModal("Couldn't start this workout. Check your connection and try again.");
            return null;
        }
        if (opened && opened.other) {
            // A different workout in progress on another device: asked,
            // outside the time limit (the question waits for an answer).
            const choice = await askAboutOther(opened.other, "start here");
            if (choice === null) return null;
            if (choice === "go") {
                adoptSession(opened.other);
                return { redirect: opened.other.workoutId };
            }
            try {
                await withinStartLimit(deleteSession(opened.other.id));
                opened = await withinStartLimit(openSession(workout.id, Date.now(), scheduledWorkoutId));
                if (opened.other) throw new Error("Another workout is in progress");
            } catch (e) {
                await showNoticeModal("Couldn't start this workout. Check your connection and try again.");
                return null;
            }
        }
        if (opened) {
            adoptSession(opened.session);
            if (opened.created) {
                // Typed-but-unsaved values belong to the workout in progress;
                // a new one drops them.
                clearDrafts();
            } else {
                // This workout was already in progress (made by a Start that
                // gave up, or on another device): resumed, with its sets.
                resumeSessionId = opened.session.id;
                scheduledWorkoutId = schedule ? schedule.id : opened.session.scheduledWorkoutId ?? null;
                try {
                    data = await withinStartLimit(fetchData(resumeSessionId));
                } catch (e) {
                    await showNoticeModal("Couldn't start this workout. Check your connection and try again.");
                    return null;
                }
            }
        }

        const workoutIds = data.workoutExercises.map(e => e.id);
        const exercises = data.exercises;
        exercises.forEach(ex => ex.sets = []);
        workout.exercises = exercises;

        return { workout, scheduledWorkoutId, resumeSessionId, workoutIds, data };
    } finally {
        if (button) {
            button.innerHTML = buttonHtml;
            button.disabled = false;
        }
    }
}

/* options (optional):
   - button: the Start button that was tapped (see prepareStart).
   - schedule: the ScheduledWorkout this session fulfills. A repeat rule's day
     that isn't saved yet (id null) is saved here, after any "discard the
     other workout" question, so declining leaves it unsaved. Finishing
     ticks it off on the calendar in the finish request itself
     (finishWorkout.js, syncCalendar). Finished with no set logged, the
     session is removed instead, and the plan stays PLANNED.
   - onComplete: where to navigate when the workout flow ends. Called both
     after finishing with nothing logged AND from the Back button on
     the workout summary. Default is renderWorkouts.
   - exerciseId: the exercise to open on (the router passes the one that
     was showing before a reload); default is the one whose set was logged
     last (components/resumeWorkout.js), or the first if none was.

   Resume: if a session is already in progress for this workout (still open
   from earlier, or restored at boot from GET /sessions/unfinished), its
   saved sets are loaded into the rows instead of starting fresh. Leaving
   the page keeps the session; only Discard deletes it.

   Returns whether the workout opened (the router goes Home if it didn't). */
export async function startWorkout(workoutId, options) {
    // A second tap while the first is still on its way would build the page
    // twice. Only held until the page is replaced: from then on the button
    // that was tapped is gone, and Resume must still work if a load hangs.
    if (startPending) return false;
    startPending = true;
    let prepared;
    try {
        prepared = await prepareStart(workoutId, options);
    } finally {
        startPending = false;
    }
    if (prepared === null) return false;
    // "Go to" the workout in progress on another device: that one opens.
    if (prepared.redirect !== undefined) {
        return startWorkout(prepared.redirect, { onComplete: function() { setActiveTab("home"); } });
    }

    const { workout, scheduledWorkoutId, resumeSessionId, workoutIds, data } = prepared;
    const onComplete = options && options.onComplete
        ? options.onComplete
        : renderWorkouts;

    // Rebuilds the page on today's (changed) list, like a reload would, on
    // the given exercise. Typed values come back from the drafts.
    function reopen(exerciseId) {
        startWorkout(workout.id, { exerciseId, onComplete });
    }

    function saveTodaysList() {
        saveLiveExercises(workout.id, workout.exercises.map(e => e.id), workoutIds);
    }

    // Deletes the sets logged today for an exercise. False (after saying so)
    // if one couldn't be deleted; the page is then rebuilt to show what's left.
    async function deleteLoggedSets(exercise) {
        // Sets still on their way first: they need their ids to go.
        await settleSaves();
        // Their videos on the phone go with them (those of sets deleted
        // before a failure too).
        const gone = [];
        try {
            for (const set of exercise.sets.slice()) {
                try {
                    await deleteSet(set.id);
                } catch (e) {
                    if (!(e instanceof ApiError && e.status === 404)) throw e;
                }
                gone.push(set);
                exercise.sets.splice(exercise.sets.indexOf(set), 1);
                touchActivity();
            }
            return true;
        } catch (e) {
            await showNoticeModal("Couldn't delete the logged sets. Check your connection and try again.");
            reopen(exercise.id);
            return false;
        } finally {
            deleteSetVideos(gone);
        }
    }

    async function removeExercise(exercise) {
        const n = exercise.sets.length;
        const confirmed = await showConfirmModal(n > 0
            ? `Remove ${exercise.name}? ${loggedSetsGo(n, "it", exercise)}`
            : `Remove ${exercise.name} from today's workout?`, "Remove");
        if (!confirmed) return;
        if (!(await deleteLoggedSets(exercise))) return;
        const index = workout.exercises.indexOf(exercise);
        workout.exercises.splice(index, 1);
        dropExerciseDrafts(workout.id, exercise.id);
        saveTodaysList();
        const next = workout.exercises[Math.min(index, workout.exercises.length - 1)];
        reopen(next.id);
    }

    // Pick one in the library; it takes the old one's place, today only.
    function replaceExercise(exercise) {
        renderMultiSelectExercisePicker({
            title: `Replace ${exercise.name}`,
            workoutLabel: workout.name,
            excludedIds: workout.exercises.map(e => e.id),
            single: true,
            replacing: exercise.name,
            confirmLabel: () => "Replace",
            onCancel: function() { reopen(exercise.id); },
            onConfirm: async function(selected) {
                const replacement = selected[0];
                const n = exercise.sets.length;
                if (n > 0) {
                    const confirmed = await showConfirmModal(
                        `Replace ${exercise.name} with ${replacement.name}? ${loggedSetsGo(n, exercise.name, exercise)}`,
                        "Replace");
                    if (!confirmed) { reopen(exercise.id); return; }
                    if (!(await deleteLoggedSets(exercise))) return;
                }
                const index = workout.exercises.indexOf(exercise);
                workout.exercises.splice(index, 1, { id: replacement.id });
                dropExerciseDrafts(workout.id, exercise.id);
                saveTodaysList();
                reopen(replacement.id);
            }
        });
    }

    function exerciseMenu(exercise) {
        const items = [{ label: "Replace exercise", onSelect: function() { replaceExercise(exercise); } }];
        if (workout.exercises.length > 1) {
            items.push({ label: "Remove exercise", danger: true, onSelect: function() { removeExercise(exercise); } });
        }
        // Its finished history goes; today's sets stay. Rebuilt so the
        // "last time" hints go with it.
        items.push({ label: "Reset exercise", danger: true, onSelect: async function() {
            if (await resetExercise(exercise, exercise.sets.length)) reopen(exercise.id);
        } });
        return items;
    }

    const pageContainer = document.getElementById("app-content");
    pageContainer.innerHTML = `
        <div class="live-head" id="live-head">
        <div class="page-actions page-top workout-top">
            ${backLinkHtml("workout-home-btn", "Home")}
            <button type="button" class="back-link" id="summary-top-back-btn" hidden></button>
        </div>
        <div class="workout-title-row">
            <h2 class="page-title">${escapeHtml(workout.name)}</h2>
            <span class="workout-stopwatch" id="workout-stopwatch" role="timer" hidden></span>
        </div>
        <div class="workout-meta">
            <span id="exercise-nav-counter"></span>
        </div>
        <div id="review-stats"></div>
        <div id="exercise-pills"></div>
        </div>
        <div id="exercise-nav-row">
            <button class="exercise-nav-btn exercise-nav-prev" id="exercise-nav-prev">
                <span class="exercise-nav-glyph">&#8249;</span>
                <span>Prev</span>
            </button>
            <div id="exercise-nav-middle"></div>
            <button class="exercise-nav-btn exercise-nav-next" id="exercise-nav-next">
                <span>Next</span>
                <span class="exercise-nav-glyph">&#8250;</span>
            </button>
        </div>
        <div id="exercise-cards"></div>
        <div id="preview-summary"></div>
    `;
    // Hidden until the review shows (setActive); set here, as the CSP
    // allows no style="" in markup.
    document.getElementById("preview-summary").style.display = "none";

    // Leaving is safe now (Home's Resume button brings you back), so no guard.
    clearNavGuard();
    // No tab bar during a live workout (or the pages it opens, like the
    // picker); Workouts is lit for when it comes back after Finish. ‹ Home
    // leaves the workout running (Home's Resume button brings you back).
    highlightTab("workouts");
    setNavVisible(false);
    const homeBtn = document.getElementById("workout-home-btn");
    homeBtn.onclick = function() {
        closeRestPanel();
        setActiveTab("home");
    };

    const cards = document.getElementById("exercise-cards");
    const previewArea = document.getElementById("preview-summary");
    const liveHead = document.getElementById("live-head");
    /* Its top stays put (layout/page.css .pinned-head) while the rest
       scrolls under it: Home, the name with the stopwatch and ⋮, the
       counter and the pills; on the review, its totals instead of the
       pills. */
    liveHead.classList.add("pinned-head");
    alignPinnedHead(liveHead);
    const reviewStats = document.getElementById("review-stats");
    const pillsRow = document.getElementById("exercise-pills");
    const navRow = document.getElementById("exercise-nav-row");
    const navCounter = document.getElementById("exercise-nav-counter");
    const prevBtn = document.getElementById("exercise-nav-prev");
    const nextBtn = document.getElementById("exercise-nav-next");
    mountRestTimer(navRow, document.getElementById("exercise-nav-middle"));
    const title = pageContainer.querySelector(".workout-title-row h2");
    const topBack = document.getElementById("summary-top-back-btn");
    topBack.onclick = function() { setActive(workout.exercises.length - 1); };
    mountWorkoutStopwatch(document.getElementById("workout-stopwatch"), workout.id);

    /* currentIndex semantics:
         0 .. workout.exercises.length - 1  → an exercise is visible
         workout.exercises.length           → the preview summary is visible */
    let currentIndex = 0;

    function isOnPreview() {
        return currentIndex === workout.exercises.length;
    }

    async function setActive(newIndex) {
        currentIndex = newIndex;
        const total = workout.exercises.length;
        closeRestPanel();

        // Pills active state — none active during preview.
        for (let i = 0; i < pillsRow.children.length; i++) {
            pillsRow.children[i].classList.toggle("active", i === currentIndex);
        }

        if (isOnPreview()) {
            for (const c of cards.children) c.classList.remove("active");
            previewArea.style.display = "block";
            pillsRow.style.display = "none";
            navRow.style.display = "none";
            // The review: ‹ the last exercise instead of ‹ Home, and
            // "Finish Push Day?" for the name.
            homeBtn.hidden = true;
            topBack.hidden = false;
            topBack.innerHTML = `${BACK_GLYPH} ${escapeHtml(workout.exercises[total - 1].name)}`;
            title.textContent = `Finish ${workout.name}?`;
            navCounter.hidden = true;
            renderFinishReview(previewArea, workout, {
                statsTarget: reviewStats,
                onFinish: function() { finishWorkout(workout, cards, scheduledWorkoutId, onComplete); },
                onExerciseClick: function(exercise) {
                    const idx = workout.exercises.indexOf(exercise);
                    if (idx >= 0) setActive(idx);
                }
            });
        } else {
            previewArea.style.display = "none";
            reviewStats.innerHTML = "";
            pillsRow.style.display = "";
            navRow.style.display = "";
            homeBtn.hidden = false;
            topBack.hidden = true;
            title.textContent = workout.name;
            navCounter.hidden = false;
            setRoute(`#/live?exercise=${workout.exercises[currentIndex].id}`);
            for (let i = 0; i < cards.children.length; i++) {
                cards.children[i].classList.toggle("active", i === currentIndex);
            }
            navCounter.textContent = `Exercise ${currentIndex + 1} of ${total}`;
            prevBtn.disabled = currentIndex === 0;
            nextBtn.disabled = false;
            // Scroll active pill into view if it's off-screen horizontally
            const activePill = pillsRow.children[currentIndex];
            if (activePill) activePill.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
        updatePills();
    }

    /* The showing exercise's pill says how many of its sets are logged
       (2/3); one with every set logged is green. Kept up to date as sets
       are added, logged and deleted (the cards change under it). Pills and
       cards are in the same order, reorders included. */
    function updatePills() {
        for (let i = 0; i < pillsRow.children.length; i++) {
            const card = cards.children[i];
            if (!card) continue;
            const rows = card.querySelectorAll(".set-input-row").length;
            const logged = card.querySelectorAll(".set-input-row.saved").length;
            const pill = pillsRow.children[i];
            // Numbers by place, so a reorder renumbers them.
            const num = String(i + 1);
            const pillNum = pill.querySelector(".exercise-pill-num");
            if (pillNum.textContent !== num) pillNum.textContent = num;
            const cardNum = card.querySelector(".exercise-card-num");
            if (cardNum && cardNum.textContent !== num) cardNum.textContent = num;
            const count = pill.querySelector(".exercise-pill-count");
            const text = i === currentIndex && rows > 0 ? `${logged}/${rows}` : "";
            if (count.textContent !== text) count.textContent = text;
            pill.classList.toggle("done", i !== currentIndex && rows > 0 && logged === rows);
        }
        // The Lock Screen card follows the exercise showing and its sets.
        showLiveCard(liveCardFromPage(workout, currentIndex, cards));
    }
    new MutationObserver(updatePills).observe(cards, {
        subtree: true, childList: true, attributes: true, attributeFilter: ["class"]
    });

    prevBtn.onclick = function() {
        if (currentIndex > 0) setActive(currentIndex - 1);
    };
    nextBtn.onclick = function() {
        if (currentIndex < workout.exercises.length) setActive(currentIndex + 1);
    };

    // Review is reached with Next on the last exercise; Add, Reset and
    // Discard live in the ⋮ on the title line.
    const workoutMore = createMoreButton("Workout options", function() {
        return [
            { label: "Add exercise", onSelect: addExercises },
            { label: "Reset workout", danger: true, onSelect: resetThisWorkout },
            { label: "Discard workout", danger: true, onSelect: discardWorkout }
        ];
    });
    workoutMore.classList.add("plain");
    pageContainer.querySelector(".workout-title-row").appendChild(workoutMore);

    // Its finished sessions go; today's sets stay. Rebuilt on the exercise
    // showing so the "last time" hints are fetched again (an exercise done
    // in another workout then hints from there).
    async function resetThisWorkout() {
        if (!(await resetWorkout(workout))) return;
        const showing = workout.exercises[Math.min(currentIndex, workout.exercises.length - 1)];
        reopen(showing.id);
    }

    // Pick one or more in the library; they go at the end, today only, and
    // the first of them shows.
    function addExercises() {
        const showing = workout.exercises[Math.min(currentIndex, workout.exercises.length - 1)];
        renderMultiSelectExercisePicker({
            title: `Add to ${workout.name}`,
            excludedIds: workout.exercises.map(e => e.id),
            confirmLabel: n => n === 1 ? "Add 1 exercise" : `Add ${n} exercises`,
            onCancel: function() { reopen(showing.id); },
            onConfirm: async function(selected) {
                for (const ex of selected) workout.exercises.push({ id: ex.id });
                saveTodaysList();
                reopen(selected[0].id);
            }
        });
    }

    async function discardWorkout() {
        const hasSets = workout.exercises.some(ex => ex.sets && ex.sets.length > 0);
        if (await discardOpenWorkout(hasSets)) onComplete();
    }

    /* Handle a pill drag-to-reorder. The helper leaves the dragged pill in
       its original DOM position (just snaps the position:fixed lift back),
       so we manually move the pill, the workout.exercises entry, and the
       exercise-cards DOM into their new positions, then re-renumber pill
       labels and refresh the active state by exercise reference. */
    function onPillReorder(from, to) {
        const wasOnPreview = isOnPreview();
        const currentRef = wasOnPreview ? null : workout.exercises[currentIndex];

        const [moved] = workout.exercises.splice(from, 1);
        workout.exercises.splice(to, 0, moved);

        const pillEl = pillsRow.children[from];
        pillsRow.removeChild(pillEl);
        const pillRef = pillsRow.children[to] || null;
        pillsRow.insertBefore(pillEl, pillRef);

        const cardEl = cards.children[from];
        cards.removeChild(cardEl);
        const refNode = cards.children[to] || null;
        cards.insertBefore(cardEl, refNode);

        // Kept like any other change to today's list, so a reload or a
        // rebuild (add, replace, remove) doesn't undo it.
        saveTodaysList();

        const total = workout.exercises.length;
        if (wasOnPreview) {
            setActive(total);
        } else {
            const newIdx = workout.exercises.indexOf(currentRef);
            setActive(newIdx >= 0 ? newIdx : 0);
        }
    }

    // From the start's one request (prepareStart): last time's sets per
    // exercise (when resuming, before this session), and the session's own
    // sets to fill the rows. Never done in this workout (added or swapped
    // in today, or new to it): the hints come from the last time it was
    // done in any workout, and the card says where.
    const lastSetsByExercise = workout.exercises.map(ex => data.lastSets[ex.id] || []);
    const resumedSets = data.sessionSets || [];
    const lastDoneElsewhere = workout.exercises.map((ex, i) =>
        lastSetsByExercise[i].length > 0 ? null : (data.lastDone[ex.id] ?? null));

    for (let i = 0; i < workout.exercises.length; i++) {
        const exercise = workout.exercises[i];
        const elsewhere = lastDoneElsewhere[i];
        setHints(exercise, lastSetsByExercise[i], elsewhere);
        const saved = resumedSets
            .filter(s => s.exerciseId === exercise.id)
            .sort((a, b) => a.id - b.id);

        // Pill — tap to jump, long-press + horizontal drag to reorder.
        const pill = document.createElement("button");
        pill.className = "exercise-pill";
        // Its number and initials (BB for Barbell Bench Press): short, so
        // every tab is about the same size; the full name is its label.
        pill.setAttribute("aria-label", exercise.name);
        pill.title = exercise.name;
        pill.innerHTML = `<span class="exercise-pill-num">${i + 1}</span><span class="exercise-pill-name" aria-hidden="true">${escapeHtml(exerciseInitials(exercise.name))}</span><span class="exercise-pill-count"></span>`;
        pill.onclick = function() {
            const idx = Array.from(pillsRow.children).indexOf(pill);
            if (idx >= 0) setActive(idx);
        };
        if (workout.exercises.length > 1) {
            attachLongPressDrag(pill, {
                axis: "x",
                onReorder: onPillReorder
            });
        }
        pillsRow.appendChild(pill);

        appendExerciseCard(cards, workout, exercise, i, {
            saved,
            elsewhere,
            menu: function() { return exerciseMenu(exercise); }
        });
    }

    restoreDrafts(workout);
    // iPhone app: each row's last video, once the server says which (the rows redraw).
    loadLastVideos(workout.id, workout.exercises, resumeSessionId);
    // Asked for (a reload's page, or reopen); else resuming lands on the
    // exercise logged last (components/resumeWorkout.js), a fresh start on the first.
    const openOn = options && options.exerciseId != null ? options.exerciseId : lastLoggedExerciseId(resumedSets);
    const startIndex = workout.exercises.findIndex(e => e.id === openOn);
    setActive(Math.max(startIndex, 0));
    // A set being timed before a reload (setTimer.js) opens again.
    resumeSetTimer(workout.id);
    return true;
}

/* Discards the workout in progress (the live workout's ⋮, and the ⋮ of
   that workout on the Workouts tab, its overview and the calendar): asks
   first (red menu items always do, even before any set is logged), then
   deletes it with its sets. True if it went; false on Cancel, or if the
   delete failed (it says so and keeps the workout).
   hasSets: whether sets are logged, when the caller knows (the live page);
   otherwise the server is asked, and if it can't be, the question covers
   both. */
export async function discardOpenWorkout(hasSets) {
    if (hasSets === undefined && state.currentSessionId !== null) {
        try {
            hasSets = (await fetchSessionSets(state.currentSessionId)).length > 0;
        } catch (e) { /* offline: asked either way */ }
    }
    const question = hasSets === undefined ? "Discard this workout? Any sets you logged are deleted."
        : hasSets ? "Discard this workout? The sets you logged are deleted."
        : "Discard this workout?";
    if (!(await showConfirmModal(question, "Discard"))) return false;
    try {
        await abandonSession();
    } catch (e) {
        await showNoticeModal("Couldn't discard. Check your connection and try again.");
        return false;
    }
    endLocalWorkout();
    return true;
}

/* Typed-but-unsaved values from before a reload go into the first
   unsaved rows of their exercise and side, adding rows if needed. */
function restoreDrafts(workout) {
    const drafts = loadDrafts(workout.id);
    workout.exercises.forEach(function(exercise, i) {
        const bySide = drafts[exercise.id];
        if (!bySide) return;
        const container = document.getElementById("sets-" + i);
        const unsavedRows = key => Array.from(container.querySelectorAll(".set-input-row"))
            .filter(r => !r._savedSet && sideKey(r.dataset.side) === key);
        for (const key of Object.keys(bySide)) {
            const list = bySide[key];
            while (unsavedRows(key).length < list.length) {
                if (exercise.unilateral === true) {
                    container.appendChild(createInputRow(workout, exercise, i, "LEFT"));
                    container.appendChild(createInputRow(workout, exercise, i, "RIGHT"));
                } else {
                    container.appendChild(createInputRow(workout, exercise, i, null));
                }
            }
            updateHeaderVisibility(i);
            renumberSetRows(i, exercise);
            const rows = unsavedRows(key);
            list.forEach((d, k) => rows[k]._applyDraft(d));
        }
    });
}
