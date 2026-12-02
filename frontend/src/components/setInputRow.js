import { state, clearCurrentSession } from "../state.js";
import { createSet, updateSet, deleteSet, ApiError } from "../api.js";
import { restAfterSet } from "./restTimer.js";
import { ensureCurrentSession, maybeCleanupOrphanSession, touchActivity, markWorkoutStarted } from "../session.js";
import { saveExerciseDrafts } from "../drafts.js";
import { logColumns, optionalColumns, MAX_SET_WEIGHT_KG, MAX_SET_DISTANCE_KM, MAX_RIR } from "../config.js";
import { formatMetres } from "../utils/format.js";

// A row's boxes are its exercise's logColumns; time's headings are min, sec.
const HEADERS = { weight: "Kg", reps: "Reps", rir: "RIR", km: "km", metres: "m" };

/* The raw box values ("" when empty) of a set's numbers, as a row shows
   them: w, r, rir (reps in reserve), the distance as km and as metres (mt;
   a row has only one of the two boxes), and the time as m and s. */
function boxValues(set, optionalWeight) {
    const v = { w: optionalWeight && !set.weight ? "" : String(set.weight), r: String(set.reps),
        rir: set.rir != null ? String(set.rir) : "", km: "", mt: "", m: "", s: "" };
    if (set.distanceKm != null) {
        v.km = String(set.distanceKm);
        v.mt = formatMetres(set.distanceKm);
    }
    if (set.durationSeconds != null) {
        v.m = String(Math.floor(set.durationSeconds / 60));
        v.s = String(set.durationSeconds % 60).padStart(2, "0");
    }
    return v;
}

// 75 → "1:15"; with a sign for the last-time arrows.
function formatSeconds(total) {
    const abs = Math.abs(total);
    return `${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, "0")}`;
}

/* A long distance can be wider than the km box: it depends on the digits
   (999.99 is wider than 160.25) and the phone's font, so the box is
   measured. Its text is smaller (.km-long) only while it doesn't fit. */
function fitKmText(box) {
    box.classList.remove("km-long");
    if (box.scrollWidth > box.clientWidth) box.classList.add("km-long");
}

// A hidden card's boxes have no width to measure, so each km box is
// measured again when its size changes, e.g. when its card is shown.
/* Saves and deletes still on their way, so a page can wait for them before
   leaving (editing a finished workout: its summary must show the change). */
const inFlight = new Set();
function track(promise) {
    inFlight.add(promise);
    promise.finally(() => inFlight.delete(promise)).catch(() => {});
    return promise;
}

/* Resolves once every save has finished (or failed), including one a row
   is about to start because focus just left it (that waits a tick). */
export async function settleSaves() {
    await new Promise(resolve => setTimeout(resolve, 0));
    await Promise.allSettled([...inFlight]);
}

const kmBoxResizes = new ResizeObserver(function(entries) {
    for (const entry of entries) fitKmText(entry.target);
});

function cellHtml(col) {
    if (col === "time") {
        return `
        <div class="set-input-cell set-time-cell" data-col="time">
            <div class="set-time">
                <input type="text" inputmode="numeric" autocomplete="off" maxlength="3" class="set-input min-input" aria-label="Minutes">
                <span class="set-time-colon">:</span>
                <input type="text" inputmode="numeric" autocomplete="off" maxlength="2" class="set-input sec-input" aria-label="Seconds">
            </div>
            <span class="set-input-delta"></span>
        </div>`;
    }
    const input = {
        weight: `<input type="text" inputmode="decimal" autocomplete="off" maxlength="6" class="set-input weight-input">`,
        reps: `<input type="text" inputmode="numeric" autocomplete="off" maxlength="3" class="set-input reps-input">`,
        rir: `<input type="text" inputmode="numeric" autocomplete="off" maxlength="2" class="set-input rir-input" aria-label="Reps in reserve">`,
        km: `<input type="text" inputmode="decimal" autocomplete="off" maxlength="6" class="set-input km-input">`,
        metres: `<input type="text" inputmode="decimal" autocomplete="off" maxlength="6" class="set-input metres-input">`
    }[col];
    return `
        <div class="set-input-cell" data-col="${col}">
            ${input}
            <span class="set-input-delta"></span>
        </div>`;
}

/* savedSet (optional): an already-persisted set to show in the row, used
   when resuming an in-progress session.

   workout.pastSessionId (views/editSession.js): the row edits that finished
   session instead of the workout in progress. Its sets go straight into it,
   and nothing of a live workout happens: no session is started or deleted
   when emptied (that would be the live one), no rest, no activity, no
   drafts (they're kept per workout, so they'd mix with a live one's). */
export function createInputRow(workout, exercise, exerciseIndex, side, savedSet) {
    const pastSessionId = workout.pastSessionId ?? null;
    const isPast = pastSessionId !== null;
    const isUnilateral = exercise.unilateral === true;
    const columns = logColumns(exercise.logType);
    const optional = optionalColumns(exercise.logType);
    const optionalTime = optional.includes("time");
    // Weight & time: no weight is bodyweight, sent and kept as 0 kg.
    const optionalWeight = optional.includes("weight");
    /* A live set with a time is timed in the set timer's panel
       (components/setTimer.js), not typed: the row shows what's logged as
       one button that opens the panel, and its boxes stay hidden (the panel
       fills them, and they save as typed ones do). Editing a finished
       workout too, the panel opening straight into typing. */
    const timed = columns.includes("time");
    const row = document.createElement("div");
    row.className = "set-input-row" + (timed ? " timed" : "");
    if (side) row.dataset.side = side;
    row._savedSet = null;
    row._columns = columns;
    row.innerHTML = `
        <div class="set-input-num"></div>
        ${timed ? `<button type="button" class="set-timed-show"></button>` : ""}
        ${columns.map(cellHtml).join("")}
        <button class="set-input-retry" aria-label="Retry">&#8635;</button>
        <button class="set-input-cancel">&#10005;</button>
        <div class="set-input-error"></div>
    `;
    // The row's boxes by value key; those the type doesn't use are absent.
    const boxes = {
        w: row.querySelector(".weight-input"),
        r: row.querySelector(".reps-input"),
        rir: row.querySelector(".rir-input"),
        km: row.querySelector(".km-input"),
        mt: row.querySelector(".metres-input"),
        m: row.querySelector(".min-input"),
        s: row.querySelector(".sec-input")
    };
    for (const key of Object.keys(boxes)) if (!boxes[key]) delete boxes[key];
    const deltaFor = col => row.querySelector(`[data-col="${col}"] .set-input-delta`);
    const cancelBtn = row.querySelector(".set-input-cancel");
    const retryBtn = row.querySelector(".set-input-retry");
    const errorEl = row.querySelector(".set-input-error");
    const numEl = row.querySelector(".set-input-num");

    const val = key => boxes[key] ? boxes[key].value : "";
    // Whether a column has something typed in. A time needs more than 0:00
    // (either box may be blank), so 0:00 counts as no time, like blank boxes.
    function filled(col) {
        if (col === "weight") return val("w") !== "";
        if (col === "reps") return val("r") !== "";
        if (col === "rir") return val("rir") !== "";
        if (col === "km") return val("km") !== "";
        if (col === "metres") return val("mt") !== "";
        return Number(val("m") || 0) * 60 + Number(val("s") || 0) > 0;
    }
    // Every column the type needs (optionalColumns may be left empty).
    function isComplete() {
        return columns.every(col => optional.includes(col) || filled(col));
    }

    /* The row's numbers, as the API takes them: only the type's own, with
       NaN for one that isn't a valid number and null for a blank optional
       one (km, RIR, or Weight & distance's time). Metres go as km. A blank min
       or sec counts as 0 (2 min, sec blank = 2:00). */
    function numbers() {
        const n = {};
        if (columns.includes("weight")) n.weight = val("w") === "" ? (optionalWeight ? 0 : NaN) : parseFloat(val("w"));
        if (columns.includes("reps")) n.reps = val("r") === "" ? NaN : Number(val("r"));
        if (columns.includes("rir")) n.rir = val("rir") === "" ? null : Number(val("rir"));
        if (columns.includes("km")) n.distanceKm = val("km") === "" ? null : parseFloat(val("km"));
        if (columns.includes("metres")) n.distanceKm = val("mt") === "" ? NaN : parseFloat(val("mt")) / 1000;
        if (columns.includes("time")) n.durationSeconds = filled("time")
            ? Number(val("m") || 0) * 60 + Number(val("s") || 0) : (optionalTime ? null : NaN);
        return n;
    }
    function isValid(n) {
        if ("weight" in n && !(n.weight >= 0 && n.weight <= MAX_SET_WEIGHT_KG)) return false;
        if ("reps" in n && !(Number.isInteger(n.reps) && n.reps > 0)) return false;
        if ("rir" in n && n.rir !== null && !(Number.isInteger(n.rir) && n.rir >= 0 && n.rir <= MAX_RIR)) return false;
        if ("durationSeconds" in n && n.durationSeconds !== null && !(n.durationSeconds > 0)) return false;
        if ("distanceKm" in n && n.distanceKm !== null && !(n.distanceKm > 0 && n.distanceKm <= MAX_SET_DISTANCE_KM)) return false;
        return true;
    }
    function matchesSaved(n) {
        const saved = row._savedSet;
        return Object.keys(n).every(k => (saved[k] ?? null) === n[k]);
    }

    /* The label is a "log last time" button only while there is something
       to fill: .complete (every needed field has a value) turns it back into
       plain text. Whether a last-time hint exists (.has-hint) is set by
       renumberSetRows, which knows the row's position. */
    function refreshTapState() {
        numEl.classList.toggle("complete", isComplete());
    }
    let persisting = false;

    /* A failed save/delete must be obvious mid-set: the row turns red with
       a message and a retry button. retry is what the button re-runs. */
    function setFailed(message, retry) {
        row.classList.remove("limit-hit");
        row.classList.add("save-failed");
        errorEl.textContent = `${message} — tap ↻ to retry`;
        retryBtn.onclick = retry;
    }
    function clearFailed() {
        row.classList.remove("save-failed", "limit-hit");
        errorEl.textContent = "";
        retryBtn.onclick = null;
    }
    row._setFailed = setFailed;
    row._clearFailed = clearFailed;

    function fill(values, onlyEmpty) {
        for (const key of Object.keys(boxes)) {
            if (values[key] === undefined) continue;
            if (onlyEmpty && boxes[key].value !== "") continue;
            boxes[key].value = values[key];
        }
    }

    if (savedSet) {
        fill(boxValues(savedSet, optionalWeight));
        row._savedSet = savedSet;
        row.classList.add("saved");
    }
    refreshTapState();

    /* A timed row's button: what's in its boxes, "100 kg · 40 m · 0:45",
       "4.5 km · 24:10", "20 kg · 0:45", "0:45" ("no time" for an optional
       one left out). */
    const timedShow = row.querySelector(".set-timed-show");
    function refreshTimedShow() {
        if (!timedShow) return;
        const parts = [];
        if (boxes.w && val("w") !== "" && !(optionalWeight && Number(val("w")) === 0)) parts.push(`${val("w")} kg`);
        if (boxes.mt && val("mt") !== "") parts.push(`${val("mt")} m`);
        if (boxes.km && val("km") !== "") parts.push(`${val("km")} km`);
        if (filled("time")) parts.push(formatSeconds(Number(val("m") || 0) * 60 + Number(val("s") || 0)));
        else if (optionalTime && parts.length) parts.push("no time");
        timedShow.textContent = parts.join(" · ");
        row.classList.toggle("has-values", row._draftValues() !== null);
    }
    if (timedShow) {
        timedShow.onclick = function() {
            row.dispatchEvent(new CustomEvent("opentimer", { bubbles: true, detail: { row } }));
        };
    }
    row._timed = timed;

    for (const box of Object.values(boxes)) {
        box.addEventListener("wheel", function() { this.blur(); });
    }

    function renderDeltaSpan(el, delta, format) {
        if (delta === 0) {
            el.textContent = "";
            el.classList.remove("pos", "neg");
            return;
        }
        const sign = delta > 0 ? "+" : "-";
        el.textContent = `${sign}${format(Math.abs(delta))}`;
        el.classList.toggle("pos", delta > 0);
        el.classList.toggle("neg", delta < 0);
    }
    function clearDelta(el) {
        el.textContent = "";
        el.classList.remove("pos", "neg");
    }

    function lookupPrev() {
        const container = document.getElementById("sets-" + exerciseIndex);
        const rows = Array.from(container.children).filter(c => !c.classList.contains("set-header-row"));
        if (isUnilateral) {
            const sameSide = rows.filter(r => r.dataset.side === side);
            const position = sameSide.indexOf(row) + 1;
            const prevList = side === "LEFT" ? exercise.previousLSets : exercise.previousRSets;
            return prevList[position - 1];
        } else {
            const position = rows.indexOf(row) + 1;
            return exercise.previousSets[position - 1];
        }
    }

    // Last time's value per column; time compares the whole time (▲0:15).
    const COMPARE = {
        weight: [n => n.weight, p => p.weight, d => String(Math.round(d * 100) / 100)],
        reps: [n => n.reps, p => p.reps, String],
        km: [n => n.distanceKm, p => p.distanceKm, d => String(Math.round(d * 100) / 100)],
        metres: [n => n.distanceKm * 1000, p => p.distanceKm != null ? p.distanceKm * 1000 : null,
                 d => String(Math.round(d * 100) / 100)],
        time: [n => n.durationSeconds, p => p.durationSeconds, formatSeconds]
    };
    function updateDeltas() {
        const prev = lookupPrev();
        const n = numbers();
        for (const col of columns) {
            // RIR isn't compared: more or less in reserve isn't better or worse.
            if (!COMPARE[col]) continue;
            const el = deltaFor(col);
            const [now, then, format] = COMPARE[col];
            const a = now(n), b = prev ? then(prev) : null;
            if (b == null || a == null || Number.isNaN(a)) clearDelta(el);
            else renderDeltaSpan(el, Math.round((a - b) * 100) / 100, format);
        }
    }

    row._updateDeltas = updateDeltas;

    // Placeholders show last time's values (or nothing). Last time without
    // a distance hints "–" in km; without a time (Weight & distance), "–"
    // in min and sec.
    let hint = {};
    row._setHint = function(prev) {
        hint = prev ? boxValues(prev, optionalWeight) : {};
        if (prev && prev.distanceKm == null) hint.km = "–";
        if (prev && optionalTime && prev.durationSeconds == null) { hint.m = "–"; hint.s = "–"; }
        for (const key of Object.keys(boxes)) boxes[key].placeholder = hint[key] ?? "";
        refreshKmBox();
        refreshTimeBoxes();
        refreshRirBox();
    };

    /* RIR left blank shows "–": always on a logged set (last time's would
       look logged), and as the hint when last time had none either. */
    function refreshRirBox() {
        if (!boxes.rir) return;
        boxes.rir.placeholder = row._savedSet ? "–" : (hint.rir || "–");
    }

    /* An optional time left empty on a logged set shows "–" (dark, like a
       value) rather than last time's time, which would look logged. */
    function refreshTimeBoxes() {
        if (!optionalTime) return;
        for (const key of ["m", "s"]) boxes[key].placeholder = row._savedSet ? "–" : (hint[key] ?? "");
    }

    /* The km box (set-input-row.css):
       - a logged set with no distance shows "–" (dark) rather than last
         time's distance, which would look logged; a "–" is centred (.km-dash)
       - a distance too wide for the box gets smaller text (fitKmText). */
    function refreshKmBox() {
        if (!boxes.km) return;
        boxes.km.placeholder = row._savedSet ? "–" : (hint.km ?? "");
        boxes.km.classList.toggle("km-dash", boxes.km.placeholder === "–");
        fitKmText(boxes.km);
    }
    if (boxes.km) kmBoxResizes.observe(boxes.km);

    // Unsaved typed values survive a reload (drafts.js); re-snapshotted on
    // every change so saving or emptying a row drops its draft.
    function saveDraft() {
        if (isPast) return;
        const container = document.getElementById("sets-" + exerciseIndex);
        if (container) saveExerciseDrafts(workout.id, exercise.id, container);
    }

    // What drafts.js keeps of this row: the typed boxes, or null if none.
    row._draftValues = function() {
        const d = {};
        for (const key of Object.keys(boxes)) if (boxes[key].value !== "") d[key] = boxes[key].value;
        return Object.keys(d).length ? d : null;
    };

    refreshTimedShow();

    // Restore a draft into this (unsaved) row; a complete one was a failed
    // save, so it is retried.
    row._applyDraft = function(d) {
        fill(d);
        onInputChange();
        if (isComplete()) persist();
    };

    function refreshSavedClass() {
        if (!row._savedSet) return;
        row.classList.toggle("saved", matchesSaved(numbers()));
    }

    function onInputChange() {
        updateDeltas();
        refreshSavedClass();
        refreshKmBox();
        refreshRirBox();
        refreshTimeBoxes();
        refreshTapState();
        refreshTimedShow();
        saveDraft();
        // The card's "Time set n" follows (exerciseCard.js).
        row.dispatchEvent(new Event("setrowchange", { bubbles: true }));
    }

    /* From the set timer's panel: the row's boxes become values (the box
       keys; "" or missing is empty) and it saves as if typed. */
    row._logValues = function(values) {
        for (const key of Object.keys(boxes)) boxes[key].value = values[key] ?? "";
        onInputChange();
        return persist();
    };
    // The row's last-time set (its hint), and its boxes' values.
    row._prev = () => lookupPrev();
    row._values = () => Object.fromEntries(Object.keys(boxes).map(k => [k, boxes[k].value]));

    /* Plain text boxes (so tapping in puts the cursor at the end, see
       utils/caretAtEnd.js), kept to numbers: weight and km take one decimal
       point, and a comma counts as one (some iPhone regions type "72,5");
       the rest take digits only, and seconds stop at 59. Weight and km
       stop at the server's limit the same way (2000 kg, 1000 km), and the
       row says why on its error line until the next change. */
    const LIMITS = {
        w: [MAX_SET_WEIGHT_KG, `Weight can be at most ${MAX_SET_WEIGHT_KG} kg`],
        km: [MAX_SET_DISTANCE_KM, `Distance can be at most ${MAX_SET_DISTANCE_KM} km`],
        rir: [MAX_RIR, `RIR can be at most ${MAX_RIR}`]
    };
    function keepNumber(input, key, decimal) {
        let v = input.value;
        if (decimal) {
            v = v.replace(/,/g, ".").replace(/[^\d.]/g, "");
            const dot = v.indexOf(".");
            if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, "");
        } else {
            v = v.replace(/\D/g, "");
        }
        if (input === boxes.s && Number(v) > 59) v = v.slice(0, -1);
        let limitHit = null;
        if (LIMITS[key]) {
            const [max, message] = LIMITS[key];
            while (v !== "" && parseFloat(v) > max) { v = v.slice(0, -1); limitHit = message; }
        }
        if (v !== input.value) input.value = v;
        showLimit(limitHit);
    }
    // A failed save's message stays: it matters more, and has the retry.
    function showLimit(message) {
        if (row.classList.contains("save-failed")) return;
        if (message === null && !row.classList.contains("limit-hit")) return;
        row.classList.toggle("limit-hit", message !== null);
        errorEl.textContent = message ?? "";
    }

    for (const [key, box] of Object.entries(boxes)) {
        const decimal = key === "w" || key === "km" || key === "mt";
        box.oninput = function() { keepNumber(box, key, decimal); onInputChange(); };
    }

    /* A saved set exists only while every needed field is filled: emptying
       one deletes it (the rest stays on screen, unsaved), and filling them
       again saves a new set. Without this, persist ignored the incomplete
       row, so the set stayed logged and came back on reload. */
    /* Logging is instant: the row shows logged, the set joins exercise.sets
       (pending: true, no id yet) and rest starts at once; the server's
       answer fills in the id. A failed save takes it all back and flags
       the row (↻). A change made while a save is on its way is saved
       after it (rerun), against the id it brings back. row._saving is the
       save on its way, so a delete can wait for the set's id. */
    let rerun = false;
    function persist() {
        // Already saving (leaving a row fires change and focusout): that
        // save runs again afterwards, and its promise stays the one to wait on.
        if (persisting && row._saving) {
            rerun = true;
            return row._saving;
        }
        row._saving = track(persistNow());
        return row._saving;
    }
    async function persistNow() {
        if (persisting) {
            rerun = true;
            return;
        }
        if (row._savedSet && !isComplete()) {
            await unlogSavedSet();
            return;
        }
        const n = numbers();
        if (!isComplete() || !isValid(n)) return;
        // A blank min or sec counts as 0; show it, so the row reads as the
        // time that's saved (3 : blank → 3 : 00). An optional time left
        // blank stays blank.
        if (n.durationSeconds != null) {
            if (boxes.m && boxes.m.value === "") boxes.m.value = "0";
            if (boxes.s && boxes.s.value === "") boxes.s.value = "00";
        }
        if (row._savedSet && matchesSaved(n)) return;
        persisting = true;
        rerun = false;
        let again = false;
        let failed = false;
        const FIELDS = ["weight", "reps", "durationSeconds", "distanceKm", "rir"];
        const saved = row._savedSet;
        const before = saved ? Object.fromEntries(FIELDS.map(k => [k, saved[k]])) : null;
        let pending = null;
        // Shown at once, before the server answers.
        if (saved) {
            Object.assign(saved, n);
        } else {
            pending = { ...n, pending: true };
            if (side) pending.side = side;
            row._savedSet = pending;
            exercise.sets.push(pending);
            // A set just logged: rest starts, in the bar's small ring (the
            // big one only opens when it's tapped): the one-side rest after
            // the first side of a set, otherwise my time. Editing a saved
            // set doesn't restart it; nor does a set when the rest timer
            // is off in Settings.
            if (!isPast) restAfterSet(side ? !partnerLogged() : false);
        }
        row.classList.add("saved");
        clearFailed();
        refreshKmBox();
        refreshTimeBoxes();
        refreshRirBox();
        if (!isPast) touchActivity();
        try {
            if (saved) {
                const updated = await updateSet(saved.id, n);
                for (const k of FIELDS) saved[k] = updated[k];
            } else {
                if (!isPast) await ensureCurrentSession(workout);
                const body = { ...n };
                if (side) body.side = side;
                // The same object stays in exercise.sets, now with its id.
                Object.assign(pending, await createSet(isPast ? pastSessionId : state.currentSessionId, exercise.id, body));
                delete pending.pending;
            }
            saveDraft();
            goneRetried = false;
        } catch (e) {
            failed = true;
            // Back to what was saved before: the old values, or no set.
            if (saved) {
                Object.assign(saved, before);
            } else {
                const idx = exercise.sets.indexOf(pending);
                if (idx >= 0) exercise.sets.splice(idx, 1);
                if (row._savedSet === pending) row._savedSet = null;
            }
            if (e instanceof ApiError && e.status === 404 && !goneRetried) {
                // Gone on the server (another device deleted it, or
                // discarded the workout): save the row afresh, once.
                goneRetried = true;
                again = forgetGone();
            }
            if (!again) {
                row.classList.remove("saved");
                setFailed("Not saved", persist);
                refreshKmBox();
                refreshTimeBoxes();
                refreshRirBox();
                saveDraft();
            }
        } finally {
            persisting = false;
        }
        if (again) return persistNow();
        // Changed while saving: save what's on screen now.
        if (rerun && !failed) {
            rerun = false;
            return persistNow();
        }
        rerun = false;
    }

    /* A one-sided row's partner, the other side of the same set (R2's is
       L2), and whether it's logged: if not, this is the set's first side. */
    function partnerLogged() {
        const container = document.getElementById("sets-" + exerciseIndex);
        if (!container) return false;
        const rows = Array.from(container.children).filter(c => !c.classList.contains("set-header-row"));
        const position = rows.filter(r => r.dataset.side === side).indexOf(row);
        const other = side === "LEFT" ? "RIGHT" : "LEFT";
        const partner = rows.filter(r => r.dataset.side === other)[position];
        return Boolean(partner && partner._savedSet);
    }

    /* After a 404: a saved set that's gone becomes an unsaved row, so the
       retry creates it again; a live workout whose session is gone starts
       a new one with the first set (same Start time and plan). True if
       there's something to retry; a finished workout that's gone has none. */
    let goneRetried = false;
    function forgetGone() {
        if (row._savedSet) {
            const idx = exercise.sets.indexOf(row._savedSet);
            if (idx >= 0) exercise.sets.splice(idx, 1);
            row._savedSet = null;
            return true;
        }
        if (isPast || state.currentSessionId === null) return false;
        const startedAt = state.currentStartedAt;
        const planId = state.currentPlanId;
        clearCurrentSession();
        markWorkoutStarted(workout.id, startedAt, planId);
        return true;
    }

    /* Saves when focus leaves the row, so min then sec (or km then time)
       save once, together, rather than box by box. */
    function persistOnLeave() {
        setTimeout(function() {
            if (!row.contains(document.activeElement)) persist();
        }, 0);
    }
    row.addEventListener("change", persistOnLeave);
    row.addEventListener("focusout", persistOnLeave);

    // Deletes the row's saved set but keeps the row and whatever it shows.
    async function unlogSavedSet() {
        const saved = row._savedSet;
        // Detach first so refilling the row right after creates a new set
        // instead of updating the one being deleted.
        row._savedSet = null;
        row.classList.remove("saved");
        refreshRirBox();
        try {
            await deleteSet(saved.id);
            if (!isPast) touchActivity();
            const idx = exercise.sets.indexOf(saved);
            if (idx >= 0) exercise.sets.splice(idx, 1);
            clearFailed();
            if (!isPast) await maybeCleanupOrphanSession(workout);
        } catch (e) {
            row._savedSet = saved;
            // persist re-decides on retry: still incomplete → delete again,
            // refilled meanwhile → update the set instead.
            setFailed("Not deleted", persist);
        }
        onInputChange();
    }

    /* Tap the "Set 01" label to log last time's values (the placeholder
       hints) in one go. Only empty fields are filled, so a stray tap never
       overwrites a logged value, and "new weight, same reps" is one tap.
       The time is one value: it's filled only if both its boxes are empty. */
    numEl.onclick = function() {
        const prev = lookupPrev();
        if (!prev) return;
        const before = JSON.stringify(row._draftValues());
        const hint = boxValues(prev, optionalWeight);
        if (filled("time")) { delete hint.m; delete hint.s; }
        fill(hint, true);
        if (JSON.stringify(row._draftValues()) === before) return;
        onInputChange();
        persist();
    };

    async function deleteRowSet(r) {
        // A set still on its way: wait for its id (or its failure).
        if (r._saving) await r._saving.catch(() => {});
        if (r._savedSet) {
            await deleteSet(r._savedSet.id);
            if (!isPast) touchActivity();
            const idx = exercise.sets.indexOf(r._savedSet);
            if (idx >= 0) exercise.sets.splice(idx, 1);
        }
        const km = r.querySelector(".km-input");
        if (km) kmBoxResizes.unobserve(km);
        r.remove();
    }

    async function afterRowsRemoved() {
        saveDraft();
        if (!isPast) await maybeCleanupOrphanSession(workout);
        updateHeaderVisibility(exerciseIndex);
        renumberSetRows(exerciseIndex, exercise);
    }

    // Deletes one row; on failure the row stays, flagged, retrying just itself.
    async function deleteOrFlag(r) {
        try {
            await deleteRowSet(r);
            return true;
        } catch (e) {
            r._setFailed("Not deleted", async function() {
                if (await deleteOrFlag(r)) await afterRowsRemoved();
            });
            return false;
        }
    }

    cancelBtn.onclick = function() {
        return track(removeRow());
    };
    async function removeRow() {
        if (isUnilateral) {
            const container = document.getElementById("sets-" + exerciseIndex);
            const rows = Array.from(container.children).filter(c => !c.classList.contains("set-header-row"));
            const sameSide = rows.filter(r => r.dataset.side === side);
            const position = sameSide.indexOf(row) + 1;
            const otherSide = side === "LEFT" ? "RIGHT" : "LEFT";
            const otherSideRows = rows.filter(r => r.dataset.side === otherSide);
            const partnerRow = otherSideRows[position - 1] || null;
            await deleteOrFlag(row);
            if (partnerRow) await deleteOrFlag(partnerRow);
        } else {
            await deleteOrFlag(row);
        }
        await afterRowsRemoved();
    };

    return row;
}

export function updateHeaderVisibility(exerciseIndex) {
    const container = document.getElementById("sets-" + exerciseIndex);
    const existingHeader = container.querySelector(".set-header-row");
    const firstRow = Array.from(container.children).find(c => !c.classList.contains("set-header-row"));
    if (firstRow && !existingHeader) {
        container.insertBefore(createHeaderRow(firstRow._columns), container.firstChild);
    } else if (!firstRow && existingHeader) {
        existingHeader.remove();
    }
}

// Headings over the boxes, laid out like a row so each sits over its own;
// the time has one over each of its boxes, min and sec.
function createHeaderRow(columns) {
    const row = document.createElement("div");
    row.className = "set-header-row";
    row.innerHTML = `
        <div class="set-input-num">Set</div>
        ${columns.map(col => col === "time" ? `
        <div class="set-header-cell set-time-cell">
            <div class="set-time">
                <span class="set-time-head">min</span>
                <span class="set-time-colon" aria-hidden="true">:</span>
                <span class="set-time-head">sec</span>
            </div>
        </div>` : `<div class="set-header-cell" data-col="${col}">${HEADERS[col]}</div>`).join("")}
    `;
    return row;
}

export function renumberSetRows(exerciseIndex, exercise) {
    const container = document.getElementById("sets-" + exerciseIndex);
    const isUnilateral = exercise.unilateral === true;
    if (isUnilateral) {
        let leftCount = 0;
        let rightCount = 0;
        for (const child of container.children) {
            if (child.classList.contains("set-header-row")) continue;
            const side = child.dataset.side;
            let label, prev;
            if (side === "LEFT") {
                leftCount++;
                label = `L${leftCount}`;
                prev = exercise.previousLSets[leftCount - 1];
            } else {
                rightCount++;
                label = `R${rightCount}`;
                prev = exercise.previousRSets[rightCount - 1];
            }
            const numEl = child.querySelector(".set-num, .set-input-num");
            if (numEl) numEl.textContent = label;
            if (numEl) numEl.classList.toggle("has-hint", Boolean(prev));
            if (child._setHint) child._setHint(prev);
            if (child._updateDeltas) child._updateDeltas();
        }
    } else {
        let position = 0;
        for (const child of container.children) {
            if (child.classList.contains("set-header-row")) continue;
            position++;
            const label = String(position);
            const prev = exercise.previousSets[position - 1];
            const numEl = child.querySelector(".set-num, .set-input-num");
            if (numEl) numEl.textContent = label;
            if (numEl) numEl.classList.toggle("has-hint", Boolean(prev));
            if (child._setHint) child._setHint(prev);
            if (child._updateDeltas) child._updateDeltas();
        }
    }
    container.dispatchEvent(new Event("setrowchange", { bubbles: true }));
}
