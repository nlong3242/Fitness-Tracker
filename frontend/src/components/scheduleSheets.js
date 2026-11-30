import { escapeHtml, lastDoneText } from "../utils/format.js";
import { WEEKDAY_NAMES, firstRepeatDay, repeatLabel } from "../utils/repeat.js";
import { openSheet } from "./filterSheet.js";

/* The schedule sheets (styles/components/schedule-sheet.css): up from the
   bottom like Filters (filterSheet.js openSheet), closed with a drag down,
   a tap outside or Esc instead of a Cancel button.
   - showScheduleModal: the Calendar's + Plan a workout, which workout on
     a given day.
   - showScheduleForWorkoutModal: a workout's Schedule, which day, or a
     repeating plan (also Change repeat).
   - showRescheduleModal: moving a planned day to another.
   Days are picked from a row of the next two weeks (Today, Tmrw, Thu 3...)
   ending in More, the phone's own date picker; a line in plain words says
   what will happen, and the button under it shows only once it can be
   pressed. */

const STRIP_DAYS = 14;

// More's icon: the Calendar tab's (bottomNav.js), in the sheet's pink.
const CALENDAR_ICON = `<svg class="sch-more-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/>
    <path d="M3 10h18"/><path d="M8 3v4"/><path d="M16 3v4"/></svg>`;

function dateOf(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
}

function isoOf(date) {
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${m}-${d}`;
}

function addDays(iso, n) {
    const d = dateOf(iso);
    d.setDate(d.getDate() + n);
    return isoOf(d);
}

// "Thu 3 Dec"
function dayText(iso) {
    return dateOf(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

// "today", "tomorrow" or "Thu 3 Dec"
function fromText(iso, todayIso) {
    if (iso === todayIso) return "today";
    if (iso === addDays(todayIso, 1)) return "tomorrow";
    return dayText(iso);
}

// "Today", "Tomorrow" or "Thu 3 Dec"
function rowDayText(iso, todayIso) {
    const t = fromText(iso, todayIso);
    return t[0].toUpperCase() + t.slice(1);
}

// "Tue & Thu", "Mon, Wed & Fri", "day" for all seven
function weekdaysText(mask) {
    const names = WEEKDAY_NAMES.filter((_, i) => mask & (1 << i));
    if (names.length === 7) return "day";
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

/* Opens a schedule sheet; setup(sheet, finish, refit) wires it up, finish
   (result) closes it with that result. Closed any other way: null. */
function scheduleSheet(label, html, setup) {
    return new Promise(function(resolve) {
        let done = false;
        let handle = null;
        function finish(result) {
            if (done) return;
            done = true;
            resolve(result);
        }
        handle = openSheet({
            label,
            className: "sch-sheet",
            html,
            // The row of days scrolls sideways; boxes are typed in.
            noDragFrom: ".sch-strip, input, textarea",
            fill: function(backdrop, close) {
                // Sized to what the keyboard leaves showing, like the pop-ups.
                backdrop.classList.add("sch-backdrop");
                const sheet = backdrop.querySelector(".sheet");
                setup(sheet, function(result) {
                    finish(result);
                    close();
                }, function() { if (handle) handle.refit(); });
                keepTypingInView(sheet);
            },
            onClose: function() { finish(null); }
        });
    });
}

/* While a box is typed in (the note, Every n days), the keyboard leaves
   the sheet little room: the line saying what will happen hides (.typing)
   and the box is scrolled into view in the sheet's body, again each time
   the keyboard changes what's showing. */
function keepTypingInView(sheet) {
    const body = sheet.querySelector(".sheet-body");
    if (!body) return;
    const typed = el => el && body.contains(el) && el.matches("textarea, input:not([type=date])");
    function reveal() {
        const el = document.activeElement;
        if (!typed(el)) return;
        const b = body.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        const room = 12; // its glow
        if (r.bottom + room > b.bottom) body.scrollTop += r.bottom + room - b.bottom;
        else if (r.top - room < b.top) body.scrollTop -= b.top - (r.top - room);
    }
    const vv = window.visualViewport;
    function onResize() {
        if (!sheet.isConnected) { vv.removeEventListener("resize", onResize); return; }
        requestAnimationFrame(reveal);
    }
    if (vv) vv.addEventListener("resize", onResize);
    sheet.addEventListener("focusin", function(e) {
        if (!typed(e.target)) return;
        sheet.classList.add("typing");
        requestAnimationFrame(reveal);
        // iOS slides the keyboard up after the focus.
        setTimeout(reveal, 350);
    });
    sheet.addEventListener("focusout", function() {
        sheet.classList.remove("typing");
    });
}

/* A date box over a part of the sheet: transparent, so a tap on that part
   opens the phone's date picker; where the browser has showPicker, a click
   opens it too (a desktop otherwise only focuses the box). */
function datePickerHtml(id, label) {
    return `<input type="date" class="sch-date-input"${id ? ` id="${id}"` : ""} aria-label="${label}">`;
}

/* pickOnClose: also take the date the picker shows when it closes. An
   iPhone sends no change for Done on the date it opened on, so without
   this, opening on a suggested day and pressing Done would pick nothing.
   Only on touch screens: a desktop's box loses focus without a pick. */
function wirePicker(input, min, onPick, pickOnClose) {
    input.min = min;
    input.onclick = function() {
        try { if (input.showPicker) input.showPicker(); } catch (e) { /* not allowed here: the tap opens it */ }
    };
    const pick = function() {
        if (input.value && input.value >= min) onPick(input.value);
    };
    input.onchange = pick;
    if (pickOnClose && matchMedia("(pointer: coarse)").matches) input.onblur = pick;
}

// The next two weeks as a row of days, then More.
function stripHtml(id, todayIso) {
    let html = "";
    for (let i = 0; i < STRIP_DAYS; i++) {
        const iso = addDays(todayIso, i);
        const top = i === 0 ? "Today" : i === 1 ? "Tmrw" : dateOf(iso).toLocaleDateString("en-GB", { weekday: "short" });
        html += `<button type="button" class="sch-day" data-date="${iso}" aria-label="${dayText(iso)}"><small>${top}</small><span>${dateOf(iso).getDate()}</span></button>`;
    }
    return `<div class="sch-strip" id="${id}">${html}
        <label class="sch-day sch-more"><small>More</small><span>${CALENDAR_ICON}</span>${datePickerHtml(null, "Pick another date")}</label></div>`;
}

/* The row of days: picks one (onPick(iso)); show(iso) lights it up, or
   More with that day on it when it's further out. was: the day it's on
   now, marked with a dot. */
function wireStrip(strip, todayIso, onPick, was) {
    const more = strip.querySelector(".sch-more");
    const moreTop = more.querySelector("small");
    const moreBig = more.querySelector("span");
    for (const day of strip.querySelectorAll(".sch-day[data-date]")) {
        if (day.dataset.date === was) day.classList.add("was");
        day.onclick = function() { onPick(day.dataset.date); };
    }
    // More opens on the first day after the row, or the later day picked.
    const moreInput = more.querySelector("input");
    const afterRow = addDays(todayIso, STRIP_DAYS);
    moreInput.value = afterRow;
    wirePicker(moreInput, todayIso, onPick, true);
    return function show(iso) {
        let inRow = false;
        for (const day of strip.querySelectorAll(".sch-day[data-date]")) {
            const on = day.dataset.date === iso;
            day.classList.toggle("on", on);
            day.setAttribute("aria-pressed", String(on));
            inRow = inRow || on;
        }
        const further = !!iso && !inRow;
        more.classList.toggle("on", further);
        moreTop.textContent = further ? dateOf(iso).toLocaleDateString("en-GB", { month: "short" }) : "More";
        moreBig.innerHTML = further ? String(dateOf(iso).getDate()) : CALENDAR_ICON;
        moreInput.value = further ? iso : afterRow;
        const shown = strip.querySelector(".sch-day.on");
        if (shown) shown.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
}

// The plain-words line and the button under it, shown once it can be pressed.
function footHtml(buttonId, label) {
    return `
        <p class="sch-error" id="sched-error" role="alert" hidden></p>
        <p class="sch-summary" id="sched-summary"></p>
        <button type="button" class="big-btn full sch-go" id="${buttonId}" disabled>${label}</button>`;
}

/* Sends it: onSave() gives the backend's Response. 2xx: done(parsed body);
   409: conflict (the message given); else the generic one. The button is
   off while it's sent, with busyLabel on it. */
async function send(button, errorEl, busyLabel, onSave, conflict, failed, done) {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = busyLabel;
    errorEl.hidden = true;
    let resp;
    try {
        resp = await onSave();
    } catch (e) {
        resp = null;
    }
    if (resp && resp.ok) {
        done(await resp.json());
        return;
    }
    errorEl.textContent = !resp ? "Couldn't reach the server. Please try again."
        : resp.status === 409 ? conflict : failed;
    errorEl.hidden = false;
    button.disabled = false;
    button.textContent = label;
}

export function showScheduleModal(options) {
    /* The Calendar's + Plan a workout. options:
       - iso:       the day, fixed (under the title)
       - workouts:  [{ id, name, lastDone }] to pick from
       - preselectWorkoutId: picked to start with (back from + Create new
                    workout, with the new one)
       - onSave(data): async, { date, workoutId, notes } → the Response
       Resolves to null (closed), { action: "create-new-workout" }, or
       { action: "save", schedule }. */
    const iso = options.iso;
    const workouts = options.workouts;
    let picked = workouts.some(w => w.id === options.preselectWorkoutId) ? options.preselectWorkoutId : null;

    return scheduleSheet("Plan a workout", `
        <h2 class="sheet-title">Plan a workout</h2>
        <p class="sch-sub">${escapeHtml(dayText(iso))}</p>
        <div class="sheet-body">
            <div class="sch-panel" id="sched-workout-list" role="radiogroup" aria-label="Workout">
                ${workouts.map(w => `
                <button type="button" class="sch-row sch-choice" role="radio" data-workout-id="${w.id}">
                    <span class="sch-choice-text">${escapeHtml(w.name)}<small>${escapeHtml(lastDoneText(w.lastDone))}</small></span>
                    <i class="sch-radio" aria-hidden="true"></i>
                </button>`).join("")}
            </div>
            <button type="button" class="dashed-add-btn sch-create" id="sched-create">+ Create new workout</button>
            <label class="sch-label" for="sched-notes">Note</label>
            <textarea class="sch-note" id="sched-notes" rows="2" placeholder="Anything to remember for this day?"></textarea>
        </div>
        ${footHtml("sched-save", "Schedule")}`,
    function(sheet, finish) {
        const rows = [...sheet.querySelectorAll(".sch-choice")];
        const button = sheet.querySelector("#sched-save");
        const summary = sheet.querySelector("#sched-summary");
        const errorEl = sheet.querySelector("#sched-error");
        function draw() {
            for (const r of rows) {
                const on = Number(r.dataset.workoutId) === picked;
                r.classList.toggle("on", on);
                r.setAttribute("aria-checked", String(on));
            }
            const w = workouts.find(x => x.id === picked);
            summary.innerHTML = w ? `${escapeHtml(w.name)} on <b>${escapeHtml(dayText(iso))}</b>` : "Pick a workout";
            button.disabled = !w;
            button.classList.toggle("ready", !!w);
        }
        for (const r of rows) {
            r.onclick = function() {
                picked = Number(r.dataset.workoutId);
                errorEl.hidden = true;
                draw();
            };
        }
        sheet.querySelector("#sched-create").onclick = function() { finish({ action: "create-new-workout" }); };
        button.onclick = function() {
            if (button.disabled) return;
            const notes = sheet.querySelector("#sched-notes").value.trim() || null;
            send(button, errorEl, "Scheduling…",
                () => options.onSave({ date: iso, workoutId: picked, notes }),
                "This workout is already scheduled for this day.", "Couldn't save. Please try again.",
                schedule => finish({ action: "save", schedule }));
        };
        draw();
        const on = sheet.querySelector(".sch-choice.on");
        if (on) on.scrollIntoView({ block: "nearest" });
    });
}

export function showScheduleForWorkoutModal(options) {
    /* A workout's Schedule: the workout is fixed, the day picked, or a
       repeating plan. options:
       - workoutName
       - todayIso:      no day before it
       - currentRepeat: its repeating plan, if it has one; a new one
                        replaces it, and the sheet says so
       - editRepeat:    instead, Change repeat: filled in from this plan,
                        with no Never
       - onSave(data):  async, { date, notes, repeat } → the Response;
                        repeat null for one day, else { weekdays |
                        everyDays, endDate } with date as its start
       Resolves to null (closed) or { schedule, firstDay } (the day to show). */
    const todayIso = options.todayIso;
    const editRepeat = options.editRepeat || null;
    const currentRepeat = options.currentRepeat || null;
    const name = escapeHtml(options.workoutName);

    return scheduleSheet(editRepeat ? "Change repeat" : "Schedule a workout", `
        <h2 class="sheet-title">${editRepeat ? "Change repeat" : `Schedule ${name}`}</h2>
        ${editRepeat ? `<p class="sch-sub">${name}</p>` : ""}
        <div class="sheet-body">
            <div id="sched-day-field">
                <div class="sch-label">Day</div>
                ${stripHtml("sched-strip", todayIso)}
            </div>
            <div class="sch-label">Repeat</div>
            <div class="sch-pills" id="sched-repeat">
                ${editRepeat ? "" : `<button type="button" class="sch-pill" data-repeat="never">Never</button>`}
                <button type="button" class="sch-pill" data-repeat="weekly">Weekly</button>
                <button type="button" class="sch-pill" data-repeat="every">Every few days</button>
            </div>
            <div id="sched-weekly" hidden>
                <div class="sch-label">On</div>
                <div class="sch-week">
                    ${WEEKDAY_NAMES.map((n, i) => `<button type="button" class="sch-dot weekday-toggle" data-day="${i}" aria-label="${n}" aria-pressed="false">${n[0]}</button>`).join("")}
                </div>
            </div>
            <div id="sched-every" hidden>
                <label class="sch-label" for="sched-every-days">Every</label>
                <div class="sch-every">
                    <input type="text" inputmode="numeric" autocomplete="off" maxlength="3" id="sched-every-days" class="sch-num">
                    <span>days</span>
                </div>
            </div>
            <div id="sched-when" hidden>
                <div class="sch-label">When</div>
                <div class="sch-panel">
                    <label class="sch-row sch-pick">
                        <span>Starts</span><em id="sched-start-text"></em>
                        ${datePickerHtml("sched-date", "Starts")}
                    </label>
                    <div class="sch-row">
                        <span>Ends</span>
                        <span class="sch-row-end">
                            <button type="button" class="sch-clear" id="sched-end-clear" aria-label="Never ends" hidden>&#10005;</button>
                            <label class="sch-pick"><em id="sched-end-text">Never</em>${datePickerHtml("sched-end", "Ends")}</label>
                        </span>
                    </div>
                </div>
                ${currentRepeat ? `<p class="sch-note-line">Repeats now: ${escapeHtml(repeatLabel(currentRepeat))}. This replaces it.</p>` : ""}
            </div>
            <div id="sched-notes-field">
                <label class="sch-label" for="sched-notes">Note</label>
                <textarea class="sch-note" id="sched-notes" rows="2" placeholder="Anything to remember for this day?"></textarea>
            </div>
        </div>
        ${footHtml("sched-save", "Schedule")}`,
    function(sheet, finish, refit) {
        const $ = sel => sheet.querySelector(sel);
        const button = $("#sched-save");
        const summary = $("#sched-summary");
        const errorEl = $("#sched-error");
        const everyInput = $("#sched-every-days");
        const startInput = $("#sched-date");
        const endInput = $("#sched-end");
        const dots = [...sheet.querySelectorAll(".sch-dot")];

        let repeatKind = editRepeat ? (editRepeat.weekdays ? "weekly" : "every") : "never";
        let date = null;
        let end = "";
        let weekdays = 0;
        if (editRepeat) {
            // A plan already running carries on from today.
            date = editRepeat.startDate > todayIso ? editRepeat.startDate : todayIso;
            end = editRepeat.endDate || "";
            if (editRepeat.weekdays) weekdays = editRepeat.weekdays;
            else everyInput.value = String(editRepeat.everyDays);
        }

        const showDay = wireStrip($("#sched-strip"), todayIso, function(iso) { date = iso; changed(); });
        wirePicker(startInput, todayIso, function(iso) { date = iso; changed(); });
        wirePicker(endInput, todayIso, function(iso) { end = iso; changed(); });
        $("#sched-end-clear").onclick = function() { end = ""; endInput.value = ""; changed(); };

        function everyDays() {
            const n = Number(everyInput.value);
            return n >= 1 && n <= 365 ? n : null;
        }
        function valid() {
            return !!date && date >= todayIso
                && (repeatKind !== "weekly" || weekdays !== 0)
                && (repeatKind !== "every" || everyDays() !== null);
        }
        function summaryHtml() {
            if (repeatKind === "never") return date ? `${name} on <b>${escapeHtml(dayText(date))}</b>` : "Pick a day";
            const until = end ? `, until ${escapeHtml(dayText(end))}` : "";
            const from = `, from ${escapeHtml(fromText(date, todayIso))}${until}`;
            if (repeatKind === "weekly") return weekdays ? `Every <b>${weekdaysText(weekdays)}</b>${from}` : "Pick the days";
            const n = everyDays();
            return n ? `Every <b>${n === 1 ? "day" : `${n} days`}</b>${from}` : "How many days apart?";
        }
        function changed() {
            errorEl.hidden = true;
            draw();
        }
        function draw() {
            const repeating = repeatKind !== "never";
            // A repeat starts today unless another day is picked.
            if (repeating && !date) date = todayIso;
            for (const p of sheet.querySelectorAll("[data-repeat]")) {
                const on = p.dataset.repeat === repeatKind;
                p.classList.toggle("on", on);
                p.setAttribute("aria-pressed", String(on));
            }
            for (const d of dots) {
                const on = (weekdays & (1 << Number(d.dataset.day))) !== 0;
                d.classList.toggle("on", on);
                d.setAttribute("aria-pressed", String(on));
            }
            $("#sched-day-field").hidden = repeating;
            $("#sched-weekly").hidden = repeatKind !== "weekly";
            $("#sched-every").hidden = repeatKind !== "every";
            $("#sched-when").hidden = !repeating;
            // A note belongs to one day, so a repeating plan has none.
            $("#sched-notes-field").hidden = repeating;
            showDay(date);
            if (date) startInput.value = date;
            $("#sched-start-text").textContent = date ? rowDayText(date, todayIso) : "";
            $("#sched-end-text").textContent = end ? dayText(end) : "Never";
            $("#sched-end-clear").hidden = !end;
            summary.innerHTML = summaryHtml();
            button.textContent = repeating ? "Set repeat" : "Schedule";
            button.disabled = !valid();
            button.classList.toggle("ready", valid());
            refit();
        }
        $("#sched-repeat").onclick = function(e) {
            const pill = e.target.closest("[data-repeat]");
            if (!pill) return;
            repeatKind = pill.dataset.repeat;
            changed();
        };
        for (const d of dots) {
            d.onclick = function() {
                weekdays ^= 1 << Number(d.dataset.day);
                changed();
            };
        }
        everyInput.oninput = function() {
            everyInput.value = everyInput.value.replace(/\D/g, "");
            changed();
        };

        button.onclick = function() {
            if (button.disabled) return;
            const repeat = repeatKind === "weekly" ? { weekdays, endDate: end || null }
                : repeatKind === "every" ? { everyDays: everyDays(), endDate: end || null }
                : null;
            let firstDay = date;
            if (repeat) {
                if (repeat.endDate && repeat.endDate < date) {
                    errorEl.textContent = "The end date can't be before the start.";
                    errorEl.hidden = false;
                    return;
                }
                firstDay = firstRepeatDay({ ...repeat, startDate: date });
                if (firstDay === null) {
                    errorEl.textContent = "None of those days fall before the end date.";
                    errorEl.hidden = false;
                    return;
                }
            }
            const notes = repeat ? null : $("#sched-notes").value.trim() || null;
            send(button, errorEl, repeat ? "Saving…" : "Scheduling…",
                () => options.onSave({ date, notes, repeat }),
                "This workout is already scheduled for that date.", "Couldn't save. Please try again.",
                schedule => finish({ schedule, firstDay }));
        };
        draw();
    });
}

export function showRescheduleModal(options) {
    /* Moving a planned day. options:
       - currentIso:  the day it's on now (marked in the row)
       - todayIso:    no day before it
       - workoutName: for the title (optional)
       - onSave(newDate): async → the Response
       Resolves to null (closed) or { schedule }. */
    const currentIso = options.currentIso;
    const todayIso = options.todayIso;
    let date = null;

    return scheduleSheet("Reschedule", `
        <h2 class="sheet-title">${options.workoutName ? `Move ${escapeHtml(options.workoutName)}` : "Reschedule"}</h2>
        <p class="sch-sub">Now on ${escapeHtml(dayText(currentIso))}</p>
        <div class="sheet-body">
            <div class="sch-label">To</div>
            ${stripHtml("resched-strip", todayIso)}
        </div>
        ${footHtml("resched-save", "Move")}`,
    function(sheet, finish) {
        const button = sheet.querySelector("#resched-save");
        const summary = sheet.querySelector("#sched-summary");
        const errorEl = sheet.querySelector("#sched-error");
        const show = wireStrip(sheet.querySelector("#resched-strip"), todayIso, function(iso) {
            date = iso;
            errorEl.hidden = true;
            draw();
        }, currentIso);
        function draw() {
            show(date);
            const ok = !!date && date !== currentIso && date >= todayIso;
            summary.innerHTML = ok ? `${escapeHtml(dayText(currentIso))} &rarr; <b>${escapeHtml(dayText(date))}</b>`
                : date === currentIso ? "It's on that day already" : "Pick a new day";
            button.disabled = !ok;
            button.classList.toggle("ready", ok);
        }
        button.onclick = function() {
            if (button.disabled) return;
            send(button, errorEl, "Moving…", () => options.onSave(date),
                "This workout is already scheduled for that date.", "Couldn't reschedule. Please try again.",
                schedule => finish({ schedule }));
        };
        draw();
    });
}
