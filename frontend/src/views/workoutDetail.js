import { findWorkout } from "../state.js";
import {
    fetchWorkoutExercises,
    keptWorkoutExercises,
    keptRepeat,
    reorderWorkoutExercises,
    removeWorkoutExercise,
    createSchedule,
    fetchRepeat,
    saveRepeat,
    stopRepeat,
    updateWorkout,
    fetchSessionsPage
} from "../api.js";
import { attachTypeSelect, workoutTypeLabel, UNCATEGORISED } from "../components/workoutType.js";
import { attachLongPressDrag } from "../utils/dragDrop.js";
import { alignPinnedHead } from "../utils/pageStrip.js";
import { showConfirmModal, showScheduleForWorkoutModal, showNoticeModal } from "../components/modals.js";
import { clearNavGuard, highlightTab } from "../components/bottomNav.js";
import { createMoreButton } from "../components/actionMenu.js";
import { renderWorkouts, workoutMenu } from "./workouts.js";
import { liveWorkout } from "../components/liveWorkout.js";
import { addExercise, replaceExercise } from "./exercisePicker.js";
import { startWorkout } from "./activeWorkout.js";
import { viewPastSessions } from "./pastSessions.js";
import { renderExercisePage } from "./exercisePage.js";
import { editExercise } from "./exerciseEdit.js";
import { navigateToCalendarDay, navigateToCalendarMonth } from "./calendar.js";
import { backToHome } from "./home.js";
import { escapeHtml, formatCategoryLabel, formatDuration, formatShortDate } from "../utils/format.js";
import { repeatLabel, repeatDates } from "../utils/repeat.js";
import { setRoute } from "../router.js";

/* Where the overview was opened from, when not the Workouts list: Home
   ("home") or the calendar, a day ("calendar/2026-12-03") or a month
   ("calendar/2026-12"). Its ‹ goes back there, its tab stays lit, and the
   route carries it (?back=) so a reload keeps it. The overview's own pages
   (an exercise, past sessions, the picker) come back to it without saying,
   so they keep it; the Workouts list opens with none. */
const ORIGIN = /^(home|calendar\/\d{4}-\d{2}(-\d{2})?)$/;
let origin = null;

function originLabel(route) {
    return route === "home" ? "Home" : "Calendar";
}

// ‹ Home or ‹ Calendar: that page again (the calendar on its day or month).
function goBackTo(route) {
    origin = null;
    if (route === "home") return backToHome();
    const when = route.slice("calendar/".length);
    if (when.length > 7) return navigateToCalendarDay(when);
    const [y, m] = when.split("-").map(Number);
    return navigateToCalendarMonth(y, m - 1);
}

/* options.from: where it's opened from (a route as above, or null for the
   Workouts list). Left out, it keeps the one it had for this workout. */
export async function viewWorkout(workoutId, options) {
    clearNavGuard();
    const workout = findWorkout(workoutId);
    if (options && "from" in options) {
        origin = options.from && ORIGIN.test(options.from) ? { workoutId, route: options.from } : null;
    } else if (origin && origin.workoutId !== workoutId) {
        origin = null;
    }
    const from = origin ? origin.route : null;
    setRoute(`#/workouts/${workoutId}` + (from ? `?back=${from}` : ""));
    highlightTab(from === "home" ? "home" : from ? "calendar" : "workouts");
    /* Drawn at once, without waiting for the server: the list as last
       fetched this session if it was, else a blank row per exercise (the
       workout list has the count) so nothing jumps when it comes. Then
       the server's list, redrawn only if it differs. */
    const kept = keptWorkoutExercises(workoutId);
    let loaded = kept !== undefined;
    if (loaded) workout.exercises = kept;

    // In progress (as on Home, the calendar and the workout list): Resume.
    const live = liveWorkout();
    const isLive = live !== null && live.id === workout.id;

    const container = document.getElementById("app-content");
    // Everything down to the Exercises heading stays put (layout/page.css
    // .pinned-head) and only the list scrolls under it. No tab bar here
    // (bottom-nav.css .task-flow): ‹ Workouts is the way out, and the list
    // gets the room.
    container.innerHTML = `
        <div class="pinned-head wd-head">
        <div class="page-actions page-top wd-top task-flow">
            <button type="button" class="back-link" id="workout-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> ${from ? originLabel(from) : "Workouts"}</button>
        </div>
        <div class="wd-title-row">
            <h2 class="page-title wd-title">${escapeHtml(workout.name)}</h2>
            <div class="wd-tags">
                <button type="button" class="type-chip" id="workout-type-btn" aria-label="Workout type"></button>
                <div class="wd-repeat" id="workout-repeat" hidden></div>
            </div>
        </div>
        <div class="wd-stats" id="wd-stats">
            <div><span class="wd-label">Exercises</span><span class="wd-big" id="wd-count">${workout.exerciseCount ?? "–"}</span></div>
            <div><span class="wd-label">Last done</span><span class="wd-big wd-mid" id="wd-last">${workout.lastDone ? formatLastDone(workout.lastDone) : "Never"}</span></div>
            <div><span class="wd-label">Took</span><span class="wd-big wd-mid" id="wd-took">–</span></div>
        </div>
        <button class="big-btn wd-start-btn${isLive ? " live" : ""}" id="workout-start-btn">${isLive ? "Resume Workout" : `<svg class="play-glyph" viewBox="0 0 10 12" aria-hidden="true"><path d="M0 0v12l10-6z"/></svg>Start Workout`}</button>
        <div class="section-label wd-section" id="wd-exercises-label">Exercises</div>
        </div>
        <ul id="exercise-list"></ul>
        <div id="exercise-list-empty" class="wd-empty" hidden></div>
        <button type="button" class="dashed-add-btn" id="workout-add-exercise-btn">+ Add Exercise</button>
    `;
    alignPinnedHead(container.querySelector(".pinned-head"));
    showTook(workout);

    document.getElementById("workout-add-exercise-btn").onclick = function() { addExercise(workoutId); };
    showTypeChip(workout);
    let repeatItems = [];
    showRepeatLine(workout, function(items) { repeatItems = items; });
    // The workout's other actions, the same ⋮ as on the workout list.
    const workoutMore = createMoreButton(`Options for ${workout.name}`, function() {
        return workoutMenu(workout, {
            pastSessions: function() { viewPastSessions(workoutId); },
            repeatItems: repeatItems,
            afterReset: function() { viewWorkout(workoutId); },
            afterDiscard: function() { viewWorkout(workoutId); }
        });
    });
    workoutMore.classList.add("plain");
    container.querySelector(".page-top").appendChild(workoutMore);
    const startBtn = document.getElementById("workout-start-btn");
    startBtn.onclick = function() { startWorkout(workoutId, { button: startBtn }); };
    document.getElementById("workout-back-btn").onclick = from ? function() { goBackTo(from); } : renderWorkouts;

    const list = document.getElementById("exercise-list");

    const exerciseOpts = {
        routeFor: id => `#/workouts/${workoutId}/exercises/${id}`,
        onBack: function() { viewWorkout(workoutId); },
        onDone: function() { viewWorkout(workoutId); },
        workout: { id: workout.id, name: workout.name }
    };

    // Each row's ⋮: changes to this workout's exercise. Tapping the row
    // itself just opens the exercise to look at.
    function rowMenu(exercise) {
        return [
            { label: "Replace exercise", onSelect: function() { replaceExercise(workoutId, exercise); } },
            { label: "Edit exercise", onSelect: function() { editExercise(exercise, exerciseOpts); } },
            { label: "Remove from workout", danger: true, onSelect: function() { removeFromWorkout(exercise); } }
        ];
    }

    // Off this workout only; the exercise stays in the library.
    async function removeFromWorkout(exercise) {
        if (!(await showConfirmModal(`Remove "${exercise.name}" from "${workout.name}"?`, "Remove"))) return;
        const resp = await removeWorkoutExercise(workout.id, exercise.id);
        if (!resp.ok) {
            await showNoticeModal("Couldn't remove the exercise.");
            return;
        }
        workout.exercises = workout.exercises.filter(e => e.id !== exercise.id);
        rebuildExerciseList();
    }

    const emptyState = document.getElementById("exercise-list-empty");

    const label = document.getElementById("wd-exercises-label");
    function rebuildExerciseList() {
        list.innerHTML = "";
        const n = loaded ? workout.exercises.length : (workout.exerciseCount || 0);
        label.innerHTML = n > 0
            ? `Exercises <span class="section-count">${n}</span>${loaded && n > 1 ? `<span class="wd-hint">Hold to reorder</span>` : ""}`
            : "";
        list.hidden = n === 0;
        if (loaded) document.getElementById("wd-count").textContent = String(n);
        if (!loaded) {
            // Start loads the exercises itself, so it can be pressed already.
            startBtn.disabled = !(workout.exerciseCount > 0) && !isLive;
            for (let i = 0; i < (workout.exerciseCount || 0); i++) list.appendChild(placeholderRow());
            return;
        }
        startBtn.disabled = workout.exercises.length === 0 && !isLive;
        if (workout.exercises.length === 0) {
            emptyState.innerHTML = `<span class="wd-empty-title">No exercises yet</span><span class="wd-sub">Add a few to start this workout.</span>`;
            emptyState.hidden = false;
            return;
        }
        emptyState.hidden = true;
        for (let i = 0; i < workout.exercises.length; i++) {
            const exercise = workout.exercises[i];
            const item = document.createElement("li");
            item.className = "exercise-row draggable-row";
            item.style.cursor = "pointer";
            // Its place, its name with its category and equipment, and a ⋮.
            const sub = [exercise.category ? formatCategoryLabel(exercise.category) : null,
                exercise.equipment && exercise.equipment !== "None" ? exercise.equipment : null].filter(Boolean).join(" · ");
            item.innerHTML = `
                <span class="wd-num">${i + 1}</span>
                <span class="wd-row-text">
                    <span class="wd-row-name">${escapeHtml(exercise.name)}</span>
                    ${sub ? `<span class="wd-sub">${escapeHtml(sub)}</span>` : ""}
                </span>`;
            const more = createMoreButton(`Options for ${exercise.name}`, function() { return rowMenu(exercise); });
            more.classList.add("plain");
            item.appendChild(more);
            item.onclick = function() { renderExercisePage(exercise, exerciseOpts); };
            list.appendChild(item);
            if (workout.exercises.length > 1) {
                attachLongPressDrag(item, {
                    onReorder: async function(from, to) {
                        const [moved] = workout.exercises.splice(from, 1);
                        workout.exercises.splice(to, 0, moved);
                        rebuildExerciseList();
                        const orderedExerciseIds = workout.exercises.map(e => e.id);
                        const resp = await reorderWorkoutExercises(workout.id, orderedExerciseIds);
                        if (!resp.ok) {
                            const [back] = workout.exercises.splice(to, 1);
                            workout.exercises.splice(from, 0, back);
                            rebuildExerciseList();
                            await showNoticeModal("Couldn't save the new order.");
                        }
                    }
                });
            }
        }
    }
    rebuildExerciseList();

    let fresh;
    try {
        fresh = await fetchWorkoutExercises(workout.id);
    } catch (e) {
        if (!loaded && list.isConnected) {
            list.innerHTML = "";
            emptyState.textContent = "Couldn't load the exercises. Check your connection, then go back and open the workout again.";
            emptyState.hidden = false;
        }
        return;
    }
    if (!list.isConnected) return; // left the page meanwhile
    if (loaded && JSON.stringify(fresh) === JSON.stringify(workout.exercises)) return;
    workout.exercises = fresh;
    loaded = true;
    rebuildExerciseList();
}

// "Mon 24 Nov", or Today / Yesterday.
function formatLastDone(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    const day = new Date(y, m - 1, d);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const daysAgo = Math.round((today - day) / 86400000);
    if (daysAgo === 0) return "Today";
    if (daysAgo === 1) return "Yesterday";
    return `${day.toLocaleDateString("en-GB", { weekday: "short" })} ${formatShortDate(iso)}`;
}

/* How long the last session took (the stopwatch's Start to Finish), and
   its day for Last done. "–" when there's none, or it wasn't timed. */
async function showTook(workout) {
    let last;
    try {
        const page = await fetchSessionsPage(workout.id, 0, 1);
        last = (page.content || [])[0];
    } catch (e) {
        return;
    }
    const took = document.getElementById("wd-took");
    if (!took || !last) return;
    if (last.durationSeconds != null) took.textContent = formatDuration(last.durationSeconds);
    if (last.date) document.getElementById("wd-last").textContent = formatLastDone(last.date);
}

// A blank exercise row, the height of a real one, while the list loads.
function placeholderRow() {
    const item = document.createElement("li");
    item.className = "exercise-row row-placeholder";
    item.setAttribute("aria-hidden", "true");
    item.innerHTML = `<span class="wd-num"></span><span class="wd-row-text"><span class="wd-row-name">&nbsp;</span><span class="wd-sub">&nbsp;</span></span>`;
    const more = createMoreButton("", function() { return []; });
    more.classList.add("plain");
    more.tabIndex = -1;
    item.appendChild(more);
    return item;
}

/* The workout's type under its name ("Uncategorised ▾" until chosen):
   tapping it opens a drop-down list; a new one is saved at once. The workouts list in state
   gets the new type too, so the Workouts tab shows it straight away. */
function showTypeChip(workout) {
    const chip = document.getElementById("workout-type-btn");
    function draw() {
        const type = workout.type || UNCATEGORISED;
        chip.innerHTML = `<span>${workoutTypeLabel(type)}</span><span class="type-chip-caret" aria-hidden="true">&#9662;</span>`;
        chip.classList.toggle("unset", type === UNCATEGORISED);
    }
    draw();
    const show = attachTypeSelect(chip, workout.type, async function(chosen) {
        if (chosen === (workout.type || UNCATEGORISED)) return;
        const before = workout.type;
        workout.type = chosen;
        draw();
        try {
            await updateWorkout(workout.id, { type: chosen });
        } catch (e) {
            workout.type = before;
            if (chip.isConnected) { draw(); show(before); }
        }
    });
}

/* "↻ Repeats Mon, Thu" when the workout has a repeating plan, with Edit and Stop
   handed to setMenuItems for the page's ⋮. It fills in after the page, which
   doesn't wait for it; if it can't be read the line and items just stay
   away. Skipping or moving one day is on the calendar. */
async function showRepeatLine(workout, setMenuItems) {
    const today = isoToday();
    // As last read this session at once (no jump on coming back), then the server's.
    const known = keptRepeat(workout.id, today);
    if (known !== undefined) drawRepeatLine(workout, known, today, setMenuItems);
    const rule = await fetchRepeat(workout.id, today).catch(() => known === undefined ? null : known);
    drawRepeatLine(workout, rule, today, setMenuItems);
}

function drawRepeatLine(workout, rule, today, setMenuItems) {
    const line = document.getElementById("workout-repeat");
    if (line === null) return; // left the page meanwhile
    line.hidden = rule === null;
    setMenuItems(repeatMenuItems(workout, rule, today, function() { showRepeatLine(workout, setMenuItems); }));
    if (rule === null) return;

    const label = repeatLabel(rule).replace(/^Every/, "every");
    const dates = repeatDates(rule, today);
    line.innerHTML = `<span class="wd-repeat-mark" aria-hidden="true">&#8635;</span> Repeats ${escapeHtml(label)}${dates ? ` <span class="wd-repeat-dates">${escapeHtml(dates)}</span>` : ""}`;
}

/* Edit repeat and Stop repeat for a workout's ⋮ (its page and the
   workout list), none without a rule. after(): redraw once one has gone
   through. */
export function repeatMenuItems(workout, rule, today, after) {
    if (!rule) return [];
    return [
        { label: "Edit repeat", onSelect: editRepeat },
        { label: "Stop repeat", danger: true, onSelect: stopIt }
    ];

    async function editRepeat() {
        const result = await showScheduleForWorkoutModal({
            workoutName: workout.name,
            todayIso: today,
            editRepeat: rule,
            onSave: function(data) {
                return saveRepeat(workout.id, { ...data.repeat, startDate: data.date }, today);
            }
        });
        if (result) after();
    }

    async function stopIt() {
        const confirmed = await showConfirmModal(
            `Stop repeating "${workout.name}"? Everything still planned from today on is removed. Days you've finished or skipped stay.`,
            "Stop"
        );
        if (!confirmed) return;
        let stopped = false;
        try {
            stopped = (await stopRepeat(workout.id, today)).ok;
        } catch (e) { /* says so below */ }
        if (!stopped) {
            await showNoticeModal("Couldn't stop repeating. Check your connection and try again.");
            return;
        }
        after();
    }
}

/* Schedule (the workout's ⋮, here and on the workout list): pick a date, or a
   repeating plan, then that day (a repeat's first) opens in the calendar. */
export async function scheduleWorkout(workout) {
    const today = isoToday();
    // Only for a note on the sheet, so it's not worth stopping for.
    const currentRepeat = await fetchRepeat(workout.id, today).catch(() => null);
    const result = await showScheduleForWorkoutModal({
        workoutName: workout.name,
        todayIso: today,
        currentRepeat: currentRepeat,
        onSave: function(data) {
            if (data.repeat) {
                return saveRepeat(workout.id, { ...data.repeat, startDate: data.date }, today);
            }
            return createSchedule({
                date: data.date,
                workoutId: workout.id,
                notes: data.notes
            });
        }
    });
    if (!result) return;
    await navigateToCalendarDay(result.firstDay);
}

export function isoToday() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}
