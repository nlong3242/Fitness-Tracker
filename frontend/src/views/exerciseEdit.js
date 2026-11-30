import { CATEGORY_ORDER, EQUIPMENT, EXERCISE_TYPES, LOG_TYPES, MUSCLES, parseMuscles } from "../config.js";
import { clearNavGuard, getNavGuard, setNavGuard } from "../components/bottomNav.js";
import { showConfirmModal, showNoticeModal } from "../components/modals.js";
import {
    copyExercise,
    createExercise,
    fetchExercise,
    updateExercise,
    updateWorkoutExercise
} from "../api.js";
import { escapeHtml, formatCategoryLabel } from "../utils/format.js";
import { alignPageStrips, alignPinnedHead } from "../utils/pageStrip.js";
import { setRoute } from "../router.js";
import { renderExercisePage } from "./exercisePage.js";

/* Edit an exercise: from the ⋮ on the exercise page or the workout page.
   A built-in exercise can't be changed, so this first offers a Custom
   copy (which takes over the user's workouts and history for it,
   see ExerciseService.copyBuiltIn) and edits that. */
export async function editExercise(exercise, opts) {
    let target = exercise;
    if (exercise.builtIn) {
        const ok = await showConfirmModal(
            "Built-in exercises can't be changed. Make a Custom copy you can edit? "
            + "Your workouts and history for it will move to the copy.",
            "Make a copy");
        if (!ok) return;
        try {
            target = await copyExercise(exercise.id);
        } catch (e) {
            await showNoticeModal("Couldn't make the copy. Check your connection and try again.");
            return;
        }
    }
    renderExerciseEditPage(target, opts);
}

/* Edit a Custom exercise, as a page of its own. Cancel and Save go back to
   opts.onDone() if given (the workout page, from its ⋮ menu), else to the
   exercise page. Delete is in the exercise page's ⋮, not here. Leaving
   by a tab with unsaved changes asks first. opts: as renderExercisePage. */
export function renderExerciseEditPage(exercise, opts) {
    clearNavGuard();
    setRoute(opts.routeFor(exercise.id) + "/edit");
    const workout = opts.workout || null;

    const form = renderExerciseForm({
        title: "Edit Exercise",
        saveLabel: "Save changes",
        initial: exercise,
        confirmTypeChange: true
    });
    setNavGuard(form.confirmLeave);
    const done = opts.onDone || function(shown) { renderExercisePage(shown, opts); };

    form.onCancel = async function() {
        if (await form.confirmLeave()) done(exercise);
    };

    form.onSave = async function(data) {
        const response = workout
            ? await updateWorkoutExercise(workout.id, exercise.id, data)
            : await updateExercise(exercise.id, data);
        if (!response.ok) throw new Error(String(response.status));
        let saved;
        try {
            saved = await fetchExercise(exercise.id);
        } catch (err) {
            saved = { ...exercise, ...data };
        }
        done(saved);
    };

}

/* Create a Custom exercise, as a page of its own (Create Exercise on the
   Exercises tab and the exercise picker). It holds unsaved state, so it
   records no route (router.js). The page it was opened from may have a
   leave-guard of its own (e.g. a new workout's draft, under the picker):
   leaving by a tab asks for both, and Cancel / Create put it back.
   opts:
     category          - preselected category (ignored unless a real one)
     onCancel()        - back to where it was opened from
     onCreated(saved)  - after the exercise is saved */
export function renderExerciseCreatePage(opts) {
    const outerGuard = getNavGuard();
    const form = renderExerciseForm({
        title: "New Exercise",
        saveLabel: "Create Exercise",
        initial: { category: CATEGORY_ORDER.includes(opts.category) ? opts.category : null },
        alwaysSavable: true
    });
    setNavGuard(async function() {
        return await form.confirmLeave() && (!outerGuard || await outerGuard());
    });

    form.onCancel = async function() {
        if (!(await form.confirmLeave())) return;
        setNavGuard(outerGuard);
        opts.onCancel();
    };

    form.onSave = async function(data) {
        const created = await createExercise(data);
        setNavGuard(outerGuard);
        opts.onCreated(created);
    };
}

/* The exercise form page shared by Create and Edit. Draws the page and
   returns { confirmLeave, onCancel, onSave(data) } - the caller
   fills in the handlers. Save is off until the name and category are set
   and (unless alwaysSavable) something changed; onSave throwing shows an
   error and lets the user try again.
   Laid out as a screen, not a card, under a pinned Cancel and title:
   Name and Category, then soft panels of rows under small headings
   (Logging; Details: the muscles and equipment, each a row opening its
   pick page, and Type), each drop-down a small box at the row's right
   end; Cues open a page of their own (openCuesPage). Create / Save floats
   in at the bottom, as the picker's Add does, once it can be pressed. */
function renderExerciseForm(cfg) {
    /* Primary and secondary muscle groups, each a list picked on a page of
       its own (openMusclesPage). Read into the list's spelling ("tris" →
       Triceps), so an old typed-in value isn't a change; a word not on the
       list stays until it's taken off. A muscle is in one group only. */
    const startPrimary = parseMuscles(cfg.initial.primaryMuscleGroups);
    const startSecondary = parseMuscles(cfg.initial.secondaryMuscleGroups).filter(m => !startPrimary.includes(m));
    const original = {
        name: cfg.initial.name || "",
        category: cfg.initial.category || null,
        primaryMuscleGroups: startPrimary.join(", "),
        secondaryMuscleGroups: startSecondary.join(", "),
        exerciseType: cfg.initial.exerciseType || "",
        equipment: cfg.initial.equipment || "",
        // One cue a line (exerciseOverview.js lists them so); read the same
        // way it's written, so stray blank lines aren't a change.
        cues: cueLines(cfg.initial.cues).join("\n"),
        unilateral: cfg.initial.unilateral === true,
        // A change still waiting for the open workout to end shows as the
        // choice, with a note (ExerciseService.changeLogType).
        logType: cfg.initial.pendingLogType || cfg.initial.logType || "WEIGHT_REPS"
    };
    const loggedNow = cfg.initial.logType || "WEIGHT_REPS";

    // Equipment from before (or not in the list) stays a choice, so it's kept.
    const equipmentChoices = original.equipment && !EQUIPMENT.includes(original.equipment)
        ? [...EQUIPMENT, original.equipment] : EQUIPMENT;

    const container = document.getElementById("app-content");
    // ‹ Cancel and the title stay put while the form scrolls under them
    // (layout/page.css .pinned-head).
    container.innerHTML = `
        <div class="pinned-head exe-head">
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="exe-cancel-btn" data-nav="back"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Cancel</button>
        </div>
        <h2 class="exh-page-title">${escapeHtml(cfg.title)}</h2>
        </div>
        <form class="exe-form" id="exe-form" novalidate>
            <div class="modal-field exe-field">
                <label class="exe-label" for="exe-name">Name <span class="required">*</span></label>
                <input type="text" id="exe-name" maxlength="120" placeholder="e.g. Cable Row">
            </div>
            <div class="modal-field exe-field">
                <span class="exe-label" id="exe-category-label">Category <span class="required">*</span></span>
                <div class="modal-pill-row" id="exe-categories" role="group" aria-labelledby="exe-category-label">
                    ${CATEGORY_ORDER.map(c => `<button type="button" class="modal-pill" data-category="${c}">${escapeHtml(formatCategoryLabel(c))}</button>`).join("")}
                </div>
            </div>

            <h3 class="exe-label exe-section">Logging</h3>
            <div class="exe-rows modal-field">
                <div class="exe-row" id="exe-logtype-field">
                    <label class="exe-row-label" for="exe-logtype">Logged as</label>
                    <span class="modal-select exe-row-select">
                        <select id="exe-logtype">
                            ${LOG_TYPES.map(t => `<option value="${t.value}">${escapeHtml(t.label)}</option>`).join("")}
                        </select>
                    </span>
                    <p class="exe-field-note" id="exe-logtype-note" hidden>Applies after your current workout</p>
                </div>
                <div class="exe-row">
                    <span class="exe-row-label" id="exe-unilateral-label">Unilateral</span>
                    <div class="modal-pill-row" role="group" aria-labelledby="exe-unilateral-label">
                        <button type="button" class="modal-pill" data-unilateral="yes">Yes</button>
                        <button type="button" class="modal-pill" data-unilateral="no">No</button>
                    </div>
                </div>
            </div>

            <h3 class="exe-label exe-section">Details · optional</h3>
            <button type="button" class="exe-pick-card" id="exe-primary-btn">
                <span class="exe-pick-card-label">Primary muscle groups</span>
                <span class="exe-pick-card-value" id="exe-primary-value"></span>
            </button>
            <button type="button" class="exe-pick-card" id="exe-secondary-btn">
                <span class="exe-pick-card-label">Secondary muscle groups</span>
                <span class="exe-pick-card-value" id="exe-secondary-value"></span>
            </button>
            <button type="button" class="exe-pick-card" id="exe-equipment-btn">
                <span class="exe-pick-card-label">Equipment</span>
                <span class="exe-pick-card-value" id="exe-equipment-value"></span>
            </button>
            <div class="exe-rows modal-field">
                <div class="exe-row">
                    <span class="exe-row-label" id="exe-type-label">Type</span>
                    <div class="modal-pill-row" role="group" aria-labelledby="exe-type-label">
                        ${EXERCISE_TYPES.map(t => `<button type="button" class="modal-pill" data-type="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join("")}
                    </div>
                </div>
            </div>

            <h3 class="exe-label exe-section">Cues · optional</h3>
            <ol class="exe-cues-preview" id="exe-cues-preview" hidden></ol>
            <button type="button" class="dashed-add-btn exe-cues-btn" id="exe-cues-btn">+ Add cues</button>
            <p class="auth-error" id="exe-error" role="alert" hidden></p>
        </form>
        <div class="picker-fade" aria-hidden="true"></div>
        <div class="cw-dock exe-dock" id="exe-dock">
            <button type="button" class="big-btn full form-save-btn" id="exe-save-btn" disabled>${escapeHtml(cfg.saveLabel)}</button>
        </div>
    `;
    document.getElementById("app-scroll").scrollTo(0, 0);
    alignPageStrips();
    alignPinnedHead(container.querySelector(".exe-head"));

    const nameInput = document.getElementById("exe-name");
    const primaryBtn = document.getElementById("exe-primary-btn");
    const secondaryBtn = document.getElementById("exe-secondary-btn");
    const primaryValue = document.getElementById("exe-primary-value");
    const secondaryValue = document.getElementById("exe-secondary-value");
    let primary = [...startPrimary];
    let secondary = [...startSecondary];
    const equipmentBtn = document.getElementById("exe-equipment-btn");
    const equipmentValue = document.getElementById("exe-equipment-value");
    const logTypeSelect = document.getElementById("exe-logtype");
    const logTypeField = document.getElementById("exe-logtype-field");
    const logTypeNote = document.getElementById("exe-logtype-note");
    const cuesPreview = document.getElementById("exe-cues-preview");
    const cuesBtn = document.getElementById("exe-cues-btn");
    const saveBtn = document.getElementById("exe-save-btn");
    const dock = document.getElementById("exe-dock");
    const errorEl = document.getElementById("exe-error");
    nameInput.value = original.name;
    let equipment = original.equipment;
    logTypeSelect.value = original.logType;
    let cues = original.cues ? original.cues.split("\n") : [];
    let category = original.category;
    let unilateral = original.unilateral;
    // A type from before the pills (typed in) shows no pill and is kept
    // until another is picked.
    let exerciseType = original.exerciseType;

    // Cardio is always Distance & time, whatever the drop-down says.
    function logType() {
        return category === "CARDIO" ? "DISTANCE_TIME" : logTypeSelect.value;
    }
    function cuesText() {
        return cues.map(c => c.trim()).filter(Boolean).join("\n");
    }

    function current() {
        return {
            name: nameInput.value,
            category: category,
            primaryMuscleGroups: primary.join(", "),
            secondaryMuscleGroups: secondary.join(", "),
            exerciseType: exerciseType,
            equipment: equipment,
            cues: cuesText(),
            unilateral: unilateral,
            logType: logType()
        };
    }
    function isDirty() {
        const cur = current();
        return Object.keys(original).some(k => cur[k] !== original[k]);
    }
    function refresh() {
        const complete = nameInput.value.trim() !== "" && category !== null;
        const savable = complete && (cfg.alwaysSavable || isDirty());
        saveBtn.disabled = !savable;
        // Create / Save floats in (with the fade under it, as the picker's
        // Add) only once the name and category are in, and, editing,
        // something changed.
        dock.classList.toggle("shown", savable);
        for (const b of container.querySelectorAll("[data-category]")) {
            b.classList.toggle("selected", b.dataset.category === category);
        }
        for (const b of container.querySelectorAll("[data-unilateral]")) {
            b.classList.toggle("selected", (b.dataset.unilateral === "yes") === unilateral);
        }
        for (const b of container.querySelectorAll("[data-type]")) {
            b.classList.toggle("selected", b.dataset.type === exerciseType);
        }
        // Each a row opening the muscles page: what's chosen, or None.
        for (const [btn, value, chosen, group] of [[primaryBtn, primaryValue, primary, "primary"], [secondaryBtn, secondaryValue, secondary, "secondary"]]) {
            value.textContent = chosen.join(", ") || "None";
            btn.classList.toggle("unset", chosen.length === 0);
        }
        equipmentValue.textContent = equipment || "None";
        equipmentBtn.classList.toggle("unset", !equipment);
        logTypeField.hidden = category === "CARDIO";
        // Still waiting, or another change that will wait the same way.
        logTypeNote.hidden = !(cfg.initial.pendingLogType && logType() !== loggedNow);
        // The cues as they'll show on the Overview, then the button.
        const shown = cueLines(cuesText());
        cuesPreview.hidden = shown.length === 0;
        cuesPreview.innerHTML = shown.map(c => `<li>${escapeHtml(c)}</li>`).join("");
        cuesBtn.textContent = shown.length ? "Edit cues" : "+ Add cues";
    }

    for (const b of container.querySelectorAll("[data-category]")) {
        b.onclick = function() { category = b.dataset.category; refresh(); };
    }
    for (const b of container.querySelectorAll("[data-unilateral]")) {
        b.onclick = function() { unilateral = b.dataset.unilateral === "yes"; refresh(); };
    }
    // Optional: tapping the picked type again clears it.
    for (const b of container.querySelectorAll("[data-type]")) {
        b.onclick = function() {
            exerciseType = exerciseType === b.dataset.type ? "" : b.dataset.type;
            refresh();
        };
    }
    for (const [btn, mode] of [[primaryBtn, "primary"], [secondaryBtn, "secondary"]]) {
        btn.onclick = function() {
            openMusclesPage(container, mode, primary, secondary, function(p, sec) {
                primary = p;
                secondary = sec;
                refresh();
            });
        };
    }
    nameInput.oninput = refresh;
    equipmentBtn.onclick = function() {
        openEquipmentPage(container, equipmentChoices, equipment, function(picked) {
            equipment = picked;
            refresh();
        });
    };
    logTypeSelect.onchange = refresh;
    cuesBtn.onclick = function() {
        openCuesPage(container, cues, function(edited) {
            cues = edited;
            refresh();
        });
    };
    refresh();

    const form = {
        // Unsaved changes: ask before throwing them away.
        confirmLeave: async function() {
            return !isDirty() || await showConfirmModal("Discard unsaved changes?", "Discard");
        },
        onCancel: null,
        onSave: null
    };

    document.getElementById("exe-cancel-btn").onclick = function() { form.onCancel(); };
    document.getElementById("exe-form").onsubmit = function(e) { e.preventDefault(); };

    saveBtn.onclick = async function() {
        const name = nameInput.value.trim();
        if (!name || !category) return;
        // Moving into or out of Cardio changes the type too.
        if (cfg.confirmTypeChange && logType() !== original.logType && !(await showConfirmModal(
                "Past sets stay in History, but this exercise starts fresh: no \"last time\" or bests from before.",
                "Change"))) return;
        saveBtn.disabled = true;
        errorEl.hidden = true;
        try {
            await form.onSave({
                name: name,
                category: category,
                primaryMuscleGroups: primary.join(", ") || null,
                secondaryMuscleGroups: secondary.join(", ") || null,
                exerciseType: exerciseType.trim() || null,
                equipment: equipment || null,
                cues: cuesText() || null,
                unilateral: unilateral,
                logType: logType()
            });
        } catch (err) {
            errorEl.textContent = "Couldn't save. Check your connection and try again.";
            errorEl.hidden = false;
            refresh();
        }
    };

    return form;
}

// One cue a line, as exerciseOverview.js shows them.
function cueLines(text) {
    return (text || "").split("\n").map(s => s.trim()).filter(Boolean);
}

/* Up to MAX_CUES cues of up to CUE_MAX characters: 10 × 390 plus the line
   breaks stays under the server's 4000 (CreateExerciseRequest.cues). */
const MAX_CUES = 10;
const CUE_MAX = 390;
const PIXEL_X = `<svg viewBox="0 0 7 7" aria-hidden="true" fill="currentColor">${[0, 1, 2, 3, 4, 5, 6].map(i => `<rect x="${i}" y="${i}" width="1" height="1"/><rect x="${6 - i}" y="${i}" width="1" height="1"/>`).join("")}</svg>`;

/* The cues, a page of their own over the exercise form: a box per cue
   ("Cue #1", "Cue #2", ...) each with an ✕, and + Add cue for another.
   Return and pasted lines start a new box, as a cue is one line. Drawn
   over the form by openSubPage; it holds no route of its own, like the
   form. done(cues) gets the boxes' text,
   empty ones dropped. */
function openCuesPage(container, start, done) {
    const cues = start.length ? [...start] : [""];
    // No cues yet: straight to typing the first.
    let focusIndex = start.length ? -1 : 0;

    const sub = openSubPage(container, "exe-cues-page", `
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="cues-back-btn" data-nav="back"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Back</button>
        </div>
        <h2 class="exh-page-title">Cues</h2>
        <p class="exe-cues-intro">Short reminders for doing it well, one per box. They show as a list on the exercise's Overview.</p>
        <div id="cues-list"></div>
        <button type="button" class="dashed-add-btn" id="cues-add-btn">+ Add cue</button>
        <p class="exe-field-note" id="cues-max-note" hidden>Up to ${MAX_CUES} cues.</p>
    `);
    const page = sub.page;

    const list = page.querySelector("#cues-list");
    const addBtn = page.querySelector("#cues-add-btn");
    const maxNote = page.querySelector("#cues-max-note");

    // Each box grows with its text: no scrolling inside a box.
    function fit(box) {
        box.style.height = "auto";
        box.style.height = `${box.scrollHeight + 4}px`;
    }

    function draw() {
        list.innerHTML = cues.map((c, i) => `
            <div class="modal-field cue-field">
                <label class="exe-label" for="cue-${i}">Cue #${i + 1}</label>
                <div class="cue-box">
                    <textarea id="cue-${i}" rows="1" maxlength="${CUE_MAX}" enterkeyhint="next" placeholder="e.g. Keep your chest up"></textarea>
                    <button type="button" class="cue-remove-btn" data-index="${i}" aria-label="Remove cue ${i + 1}">${PIXEL_X}</button>
                </div>
            </div>`).join("");
        list.querySelectorAll("textarea").forEach(function(box, i) {
            box.value = cues[i];
            box.oninput = function() {
                // Pasted lines: one box each.
                const parts = box.value.split(/\r?\n/);
                if (parts.length > 1) {
                    const extra = parts.slice(1).map(p => p.trim()).filter(Boolean).slice(0, MAX_CUES - cues.length);
                    cues.splice(i, 1, parts[0], ...extra);
                    focusIndex = i + extra.length;
                    draw();
                    return;
                }
                cues[i] = box.value;
                fit(box);
            };
            // Return: a new cue after this one.
            box.onkeydown = function(e) {
                if (e.key !== "Enter" || e.isComposing) return;
                e.preventDefault();
                if (cues.length >= MAX_CUES) return;
                cues.splice(i + 1, 0, "");
                focusIndex = i + 1;
                draw();
            };
        });
        list.querySelectorAll(".cue-remove-btn").forEach(function(btn) {
            btn.onclick = function() {
                cues.splice(Number(btn.dataset.index), 1);
                draw();
            };
        });
        const full = cues.length >= MAX_CUES;
        addBtn.hidden = full;
        maxNote.hidden = !full;
        list.querySelectorAll("textarea").forEach(fit);
        if (focusIndex >= 0) {
            const box = list.querySelectorAll("textarea")[focusIndex];
            focusIndex = -1;
            if (box) {
                box.focus();
                box.setSelectionRange(box.value.length, box.value.length);
            }
        }
    }

    addBtn.onclick = function() {
        if (cues.length >= MAX_CUES) return;
        cues.push("");
        focusIndex = cues.length - 1;
        draw();
    };
    page.querySelector("#cues-back-btn").onclick = function() {
        sub.close();
        done(cues.map(c => c.trim()).filter(Boolean));
    };
    draw();
}

/* A page of the form's own (Cues, muscle groups), drawn over it: the
   form's page is taken off the screen whole and put back by close(), so
   what was typed there, its handlers and its scroll are kept. The page
   transitions see two different pages (utils/pageTransition.js): it
   slides in, and close() from a ‹ Back (.back-link) slides back. */
function openSubPage(container, className, html) {
    const formNodes = [...container.childNodes];
    const page = document.createElement("div");
    page.className = className;
    page.innerHTML = html;
    container.replaceChildren(page);
    document.getElementById("app-scroll").scrollTo(0, 0);
    return {
        page,
        close() {
            container.replaceChildren(...formNodes);
            alignPageStrips();
        }
    };
}

/* Muscles in the list's order (config.js MUSCLES), any old word not on
   it after them. */
function inMuscleOrder(list) {
    const known = MUSCLES.filter(m => list.includes(m));
    return [...known, ...list.filter(m => !MUSCLES.includes(m))];
}

/* Primary or secondary muscle groups, picked from one list of every
   muscle: primary ones deep pink, secondary ones green, so both groups
   show on either page. A tap adds or takes off a muscle of this page's
   group; the other group's are locked (marked with their group), changed
   on their own page.
   An old word not on the list shows after it, so it can be taken off.
   ‹ Back returns to the form: done(primary, secondary). */
function openMusclesPage(container, mode, startPrimary, startSecondary, done) {
    let primary = [...startPrimary];
    let secondary = [...startSecondary];
    const isPrimary = mode === "primary";
    const groupOf = m => primary.includes(m) ? "primary" : secondary.includes(m) ? "secondary" : "";
    openPickPage(container, {
        title: `${isPrimary ? "Primary" : "Secondary"} muscle groups`,
        intro: isPrimary
            ? "Tap the muscles it mainly works. You can pick more than one. Secondary ones are changed on the Secondary page."
            : "Tap the muscles it also works. Primary ones are changed on the Primary page.",
        legend: [["primary", "Primary"], ["secondary", "Secondary"]],
        label: "Muscles",
        choices: [...MUSCLES, ...[...primary, ...secondary].filter(m => !MUSCLES.includes(m))],
        groupOf,
        // The other group's are locked, marked with their group.
        lockedTag: m => groupOf(m) !== "" && groupOf(m) !== mode ? (groupOf(m) === "primary" ? "Primary" : "Secondary") : null,
        picked: m => groupOf(m) === mode,
        tap(m) {
            const toggle = list => list.includes(m) ? list.filter(x => x !== m) : inMuscleOrder([...list, m]);
            if (isPrimary) primary = toggle(primary);
            else secondary = toggle(secondary);
        },
        back() { done(primary, secondary); }
    });
}

/* The equipment: one at most. A tap picks it (in place of another);
   the picked one tapped again clears it. One from before that isn't on
   the list is a choice too (choices). ‹ Back: done(equipment or ""). */
function openEquipmentPage(container, choices, start, done) {
    let equipment = start || "";
    openPickPage(container, {
        title: "Equipment",
        intro: "Tap what it's done with. Tap it again to clear it.",
        legend: null,
        label: "Equipment",
        choices,
        groupOf: e => e === equipment ? "primary" : "",
        lockedTag: () => null,
        picked: e => e === equipment,
        tap(e) { equipment = equipment === e ? "" : e; },
        back() { done(equipment); }
    });
}

/* The page the muscles and the equipment are picked on: a title, a
   line, maybe a colour key, then every choice in two columns. opts:
     choices          - the names, in order
     groupOf(c)       - "primary" (deep pink), "secondary" (green) or ""
     lockedTag(c)     - a word for a choice that can't be tapped here, else null
     picked(c)        - pressed on this page (for screen readers)
     tap(c)           - change the caller's state; the page then redraws
     back()           - after ‹ Back has put the form back
     legend           - [[group, label], ...] or null; label: the grid's name */
function openPickPage(container, opts) {
    const sub = openSubPage(container, "exe-pick-page", `
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="pick-back-btn" data-nav="back"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Back</button>
        </div>
        <h2 class="exh-page-title">${escapeHtml(opts.title)}</h2>
        <p class="exe-cues-intro">${escapeHtml(opts.intro)}</p>
        ${opts.legend ? `<div class="pick-key" aria-hidden="true">${opts.legend.map(([g, l]) => `<span><i class="pick-swatch ${g}"></i>${escapeHtml(l)}</span>`).join("")}</div>` : ""}
        <div class="pick-grid" id="pick-grid" role="group" aria-label="${escapeHtml(opts.label)}"></div>
    `);
    const grid = sub.page.querySelector("#pick-grid");

    function draw() {
        grid.innerHTML = opts.choices.map(c => {
            const tag = opts.lockedTag(c);
            return `<button type="button" class="pick-btn ${opts.groupOf(c)}" data-choice="${escapeHtml(c)}" aria-pressed="${opts.picked(c)}"${tag ? " disabled" : ""}>${escapeHtml(c)}${tag ? `<span class="pick-btn-tag">${escapeHtml(tag)}</span>` : ""}</button>`;
        }).join("");
        for (const b of grid.querySelectorAll(".pick-btn")) {
            b.onclick = function() {
                opts.tap(b.dataset.choice);
                draw();
            };
        }
    }

    sub.page.querySelector("#pick-back-btn").onclick = function() {
        sub.close();
        opts.back();
    };
    draw();
}
