/* The set timer: a sheet for a timed set (Plank, a run, a carry), opened
   from its card's "Time set n" or a logged set's row (exerciseCard.js).

   Ready: a 0:00 dial, last time's time, Start (and the weight first, for a
   carry). Start: a full-screen 3, 2, 1, then the dial counts up, a ring
   filling toward last time's time. Stop: the time stays on the dial (tap
   it to type a correction), the distance or weight still to fill in, then
   Log set (Save for one already logged), or Redo. "Type a time instead"
   skips the timer ("Log without the timer" where the time is optional, a
   carry's).

   Like the rest timer, it's a start time (Date.now() based), not a
   counter, and it's kept in localStorage with which set it's for: a phone
   that slept, a backgrounded app or a reload come back to it (resume).
   While it counts (or counts in), the sheet stays open: only Stop ends it.

   Logging fills the set's row (setInputRow.js row._logValues), which saves
   it as if typed: the rest timer starts as usual. */

import { stopRest, STOPWATCH_ICON } from "./restTimer.js";
import { openSheet } from "./filterSheet.js";
import { escapeHtml } from "../utils/format.js";
import { MAX_SET_WEIGHT_KG, MAX_SET_DISTANCE_KM } from "../config.js";

const KEY = "setTimer";
export const LEAD_MS = 3000;
// The ring's length in the dial's SVG (r = 48).
const RING = 2 * Math.PI * 48;

function readSaved() {
    try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; }
}
function writeSaved(value) {
    try {
        if (value) localStorage.setItem(KEY, JSON.stringify(value));
        else localStorage.removeItem(KEY);
    } catch (e) { /* private mode: it just won't survive a reload */ }
}

// Discard and Finish: a set being timed goes with the workout.
export function clearSetTimer() {
    writeSaved(null);
}

/* The live workout's cards are on the page: a set being timed (or timed
   and not logged yet) opens again on its row. Anything else is dropped. */
export function resumeSetTimer(workoutId) {
    const saved = readSaved();
    if (!saved) return;
    const card = saved.workoutId === workoutId
        && document.querySelector(`.exercise-card[data-exercise-id="${saved.exerciseId}"]`);
    if (!card || !card._resumeTimer || !card._resumeTimer(saved)) writeSaved(null);
}

// 53 → "0:53"; 1450 → "24:10"; 3723 → "1:02:03".
export function formatClock(total) {
    const s = Math.max(0, Math.floor(total));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

function secondsOf(values) {
    return Number(values.m || 0) * 60 + Number(values.s || 0);
}

// Kept to a number: digits, and for a decimal one "." (a comma counts).
function keepNumber(input, decimal, max) {
    let v = input.value;
    if (decimal) {
        v = v.replace(/,/g, ".").replace(/[^\d.]/g, "");
        const dot = v.indexOf(".");
        if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, "");
    } else {
        v = v.replace(/\D/g, "");
    }
    while (max != null && v !== "" && parseFloat(v) > max) v = v.slice(0, -1);
    if (v !== input.value) input.value = v;
}

/* options:
   - row: the set's row (setInputRow.js), filled and saved on Log set.
   - name, label: "Plank", "Set 2" (or "Set 2 · Left").
   - columns, optional: the type's (config.js logColumns / optionalColumns).
   - where: { workoutId, exerciseId, side, pos }, kept with the time so a
     reload finds the row again.
   - resume: what was kept, to carry on from.
   - typed: editing a finished workout. Nothing to time: the panel opens
     with the time's boxes ready to type and every field, and one button,
     Save (Add set for a new one). Nothing is kept for a reload. */
export function openSetTimer({ row, name, label, columns, optional, where, resume, typed }) {
    const prev = row._prev() || null;
    const prevSeconds = prev && prev.durationSeconds ? prev.durationSeconds : null;
    const logged = row.classList.contains("saved");
    const timeOptional = optional.includes("time");
    // The other boxes the set has: weight before Start, distance after.
    const fields = [
        columns.includes("weight") && { key: "w", label: optional.includes("weight") ? "Weight (optional)" : "Weight", unit: "kg",
            decimal: true, max: MAX_SET_WEIGHT_KG, before: true, need: !optional.includes("weight") },
        columns.includes("km") && { key: "km", label: "Distance", unit: "km", decimal: true, max: MAX_SET_DISTANCE_KM, need: !optional.includes("km") },
        columns.includes("metres") && { key: "mt", label: "Distance", unit: "m", decimal: true, max: MAX_SET_DISTANCE_KM * 1000, need: true }
    ].filter(Boolean);

    const current = row._values();
    const values = Object.fromEntries(fields.map(f => [f.key, current[f.key] || ""]));
    let phase = "ready";
    let startAt = null;
    let seconds = 0;
    let editing = false;
    if (resume) {
        Object.assign(values, resume.values || {});
        phase = resume.phase;
        startAt = resume.startAt;
        seconds = resume.seconds || 0;
    } else if (typed || row._draftValues()) {
        // A logged set (or one typed and not saved): straight to its numbers.
        phase = "done";
        seconds = secondsOf(current);
    }

    let ticker = null;
    let lead = null;
    let handle = null;

    function save() {
        if (typed) return;
        writeSaved(phase === "ready" ? null : { ...where, phase, startAt, seconds, values });
    }

    handle = openSheet({
        label: typed ? name : `Time ${name}`,
        className: "st-sheet" + (typed ? " st-typed" : ""),
        html: `
            <div class="st-head">
                <h2 class="st-title">${escapeHtml(name)}</h2>
                <p class="st-sub">${escapeHtml(label)}</p>
            </div>
            <div class="st-dial" id="st-dial">
                <svg class="st-arc" viewBox="0 0 100 100" aria-hidden="true">
                    <circle class="st-arc-track" cx="50" cy="50" r="48"/>
                    <circle class="st-arc-fill" cx="50" cy="50" r="48" stroke-dasharray="0 ${RING}"/>
                </svg>
                <button type="button" class="st-time" id="st-time" aria-label="Time">0:00</button>
                <div class="st-edit" id="st-edit" hidden>
                    <input type="text" inputmode="numeric" autocomplete="off" maxlength="3" id="st-min" aria-label="Minutes">
                    <span>:</span>
                    <input type="text" inputmode="numeric" autocomplete="off" maxlength="2" id="st-sec" aria-label="Seconds">
                </div>
            </div>
            <p class="st-line" id="st-line"></p>
            <div class="st-fields" id="st-fields"></div>
            <p class="st-error" id="st-error" role="alert" hidden></p>
            <div class="st-actions" id="st-actions"></div>
            <button type="button" class="st-type" id="st-type">${optional.includes("time") ? "Log without the timer" : "Type a time instead"}</button>`,
        noDragFrom: "input",
        canClose: () => phase !== "lead" && phase !== "run",
        onClose: function() {
            stopTicking();
            hideLead();
            // Closed before logging: the time goes.
            if (phase === "done") writeSaved(null);
        }
    });
    const sheet = handle.sheet;
    const $ = sel => sheet.querySelector(sel);
    const dial = $("#st-dial");
    const timeBtn = $("#st-time");
    const arcFill = sheet.querySelector(".st-arc-fill");

    // The fields: built once, shown by phase.
    $("#st-fields").innerHTML = fields.map(f => `
        <label class="st-field" data-key="${f.key}">
            <span class="st-field-label">${f.label}</span>
            <span class="st-field-box">
                <input type="text" inputmode="decimal" autocomplete="off" maxlength="7" data-key="${f.key}">
                <span class="st-field-unit">${f.unit}</span>
            </span>
        </label>`).join("");
    for (const input of sheet.querySelectorAll(".st-field input")) {
        const f = fields.find(x => x.key === input.dataset.key);
        input.value = values[f.key];
        input.oninput = function() {
            keepNumber(input, f.decimal, f.max);
            values[f.key] = input.value;
            showError("");
            if (phase !== "ready") save();
        };
    }

    function elapsed() {
        if (phase === "run") return Math.max(0, Math.floor((Date.now() - startAt) / 1000));
        return seconds;
    }

    function compareLine(s) {
        if (phase === "done" && s === 0) return timeOptional ? "No time · tap it to add one" : "";
        if (!prevSeconds) return "";
        if (s > prevSeconds) return `<b>▲ ${formatClock(s - prevSeconds)}</b> on last time`;
        if (s === prevSeconds) return "Level with last time";
        if (phase === "run") return `<b>${formatClock(prevSeconds - s)}</b> to beat last time`;
        return `▼ ${formatClock(prevSeconds - s)} on last time`;
    }
    function lastTimeLine() {
        if (!prev) return "";
        const parts = [];
        if (prev.weight != null && columns.includes("weight") && !(optional.includes("weight") && !prev.weight)) parts.push(`${prev.weight} kg`);
        if (prev.distanceKm != null && columns.includes("metres")) parts.push(`${Math.round(prev.distanceKm * 1000)} m`);
        if (prev.distanceKm != null && columns.includes("km")) parts.push(`${prev.distanceKm} km`);
        if (!prevSeconds) return parts.length ? `Last time <b>${parts.join(" · ")}</b>` : "";
        return `Last time <b>${formatClock(prevSeconds)}</b>${parts.length ? " · " + parts.join(" · ") : ""}`;
    }

    // The dial, the line under it and the ring, every tick.
    function draw() {
        const s = elapsed();
        if (!editing) timeBtn.textContent = formatClock(s);
        const ahead = prevSeconds !== null && s > prevSeconds && phase !== "ready";
        dial.classList.toggle("run", phase === "run" || phase === "lead");
        dial.classList.toggle("ahead", ahead);
        dial.classList.toggle("done", phase === "done");
        let fill = 0;
        if (phase === "run") fill = prevSeconds ? Math.min(1, s / prevSeconds) : (s % 60) / 60;
        arcFill.setAttribute("stroke-dasharray", `${(fill * RING).toFixed(1)} ${RING}`);
        const line = $("#st-line");
        line.innerHTML = phase === "ready" || phase === "lead" ? lastTimeLine() : compareLine(s);
        line.classList.toggle("ahead", ahead);
        if (lead) {
            const left = Math.max(1, Math.ceil((startAt - Date.now()) / 1000));
            lead.querySelector(".st-lead-n").textContent = String(left);
        }
    }

    function tick() {
        if (phase === "lead" && Date.now() >= startAt) {
            phase = "run";
            hideLead();
            save();
            buzz();
            render();
        }
        // Passing last time: a buzz, once.
        if (phase === "run" && prevSeconds && !passed && elapsed() > prevSeconds) {
            passed = true;
            buzz();
        }
        draw();
    }
    let passed = prevSeconds !== null && phase === "run" && elapsed() > prevSeconds;
    function startTicking() {
        if (!ticker) ticker = setInterval(tick, 250);
    }
    function stopTicking() {
        if (ticker) clearInterval(ticker);
        ticker = null;
    }
    function buzz() {
        try { if (navigator.vibrate) navigator.vibrate(60); } catch (e) { /* no vibration */ }
    }

    function showLead() {
        if (lead) return;
        lead = document.createElement("div");
        lead.className = "st-lead";
        lead.innerHTML = `
            <div class="st-lead-ring"><span class="st-lead-n">3</span></div>
            <h3 class="st-lead-title">Get ready</h3>
            <p class="st-lead-sub">${escapeHtml(name)} · ${escapeHtml(label)}</p>
            <button type="button" class="st-lead-cancel" id="st-lead-cancel">Cancel</button>`;
        document.body.appendChild(lead);
        lead.querySelector("#st-lead-cancel").onclick = function() {
            phase = "ready";
            startAt = null;
            hideLead();
            stopTicking();
            save();
            render();
        };
    }
    function hideLead() {
        if (lead) lead.remove();
        lead = null;
    }

    function showError(message) {
        const el = $("#st-error");
        el.textContent = message;
        el.hidden = !message;
    }

    function setEditing(on) {
        editing = on;
        $("#st-edit").hidden = !on;
        timeBtn.hidden = on;
        if (on) {
            const s = elapsed();
            $("#st-min").value = s ? String(Math.floor(s / 60)) : "";
            $("#st-sec").value = s ? String(s % 60).padStart(2, "0") : "";
            $("#st-min").focus();
        }
    }
    function readEdit() {
        let sec = $("#st-sec").value;
        if (Number(sec) > 59) sec = sec.slice(0, -1);
        $("#st-sec").value = sec;
        seconds = Number($("#st-min").value || 0) * 60 + Number(sec || 0);
        showError("");
        save();
        draw();
    }
    $("#st-min").oninput = function() { keepNumber(this, false); readEdit(); };
    $("#st-sec").oninput = function() { keepNumber(this, false); readEdit(); };
    timeBtn.onclick = function() {
        if (phase === "done") setEditing(true);
    };

    // What's missing or wrong, in order; "" when it can be logged.
    function problem() {
        if (!timeOptional && !(seconds > 0)) return "Add a time first.";
        for (const f of fields) {
            const v = values[f.key];
            if (v === "") {
                if (f.need) return `Add the ${f.label.toLowerCase()} first.`;
                continue;
            }
            const n = parseFloat(v);
            if (!(n >= 0) || (f.key !== "w" && !(n > 0))) return `Check the ${f.label.toLowerCase()}.`;
        }
        return "";
    }

    function render() {
        const actions = $("#st-actions");
        sheet.dataset.phase = phase;
        for (const el of sheet.querySelectorAll(".st-field")) {
            const f = fields.find(x => x.key === el.dataset.key);
            el.hidden = phase === "ready" || phase === "lead" ? !f.before : phase === "run";
        }
        $("#st-type").hidden = phase !== "ready";
        if (phase !== "done" && editing) setEditing(false);
        timeBtn.classList.toggle("editable", phase === "done");
        if (phase === "ready" || phase === "lead") {
            actions.innerHTML = `<button type="button" class="big-btn full st-go" id="st-start">${STOPWATCH_ICON}<span>Start</span></button>`;
            $("#st-start").onclick = start;
        } else if (phase === "run") {
            actions.innerHTML = `<button type="button" class="big-btn full st-stop" id="st-stop"><span class="st-stop-sq" aria-hidden="true"></span><span>Stop</span></button>`;
            $("#st-stop").onclick = stop;
        } else if (typed) {
            actions.innerHTML = `<button type="button" class="big-btn full st-log" id="st-log">${logged ? "Save" : "Add set"}</button>`;
            $("#st-log").onclick = log;
        } else {
            actions.innerHTML = `
                <button type="button" class="big-btn quiet st-redo" id="st-redo">Redo</button>
                <button type="button" class="big-btn st-log" id="st-log">${logged ? "Save" : "Log set"}</button>`;
            $("#st-redo").onclick = redo;
            $("#st-log").onclick = log;
        }
        if (phase === "lead") showLead(); else hideLead();
        if (phase === "lead" || phase === "run") startTicking(); else stopTicking();
        draw();
        handle.refit();
    }

    function start() {
        const missing = fields.find(f => f.before && f.need && values[f.key] === "");
        if (missing) {
            showError(`Add the ${missing.label.toLowerCase()} first.`);
            return;
        }
        showError("");
        // Training again: any rest is over.
        stopRest();
        phase = "lead";
        startAt = Date.now() + LEAD_MS;
        passed = false;
        save();
        render();
    }
    function stop() {
        seconds = Math.max(1, elapsed());
        phase = "done";
        save();
        render();
    }
    function redo() {
        phase = "ready";
        seconds = 0;
        startAt = null;
        showError("");
        save();
        render();
    }
    function log() {
        const message = problem();
        if (message) {
            showError(message);
            return;
        }
        const timeValues = seconds > 0
            ? { m: String(Math.floor(seconds / 60)), s: String(seconds % 60).padStart(2, "0") }
            : { m: "", s: "" };
        writeSaved(null);
        phase = "ready";
        handle.close();
        row._logValues({ ...values, ...timeValues });
    }

    $("#st-type").onclick = function() {
        phase = "done";
        seconds = 0;
        render();
        // A time to type; an optional one can stay out (tap it to add one).
        if (!timeOptional) setEditing(true);
    };

    // A count-in that ran out while away: counting already.
    if (phase === "lead" && Date.now() >= startAt) phase = "run";
    save();
    render();
    // Typed: the time's boxes, ready (an optional time left out stays a
    // "tap it to add one").
    if (typed && (seconds > 0 || !timeOptional)) setEditing(true);
}
