import { escapeHtml, formatSessionDate } from "../utils/format.js";
import { attachLongPressDrag } from "../utils/dragDrop.js";
import { renderExerciseHistory } from "./exerciseHistory.js";
import { exerciseOverviewHtml } from "./exerciseOverview.js";
import { bodyWeightInRange, BODY_WEIGHT_RANGE_MESSAGE } from "../config.js";

export function showConfirmModal(message, confirmLabel) {
    return new Promise(function(resolve) {
        const overlay = document.createElement("div");
        overlay.className = "modal-overlay";
        overlay.innerHTML = `
            <div class="modal-box">
                <div class="modal-message"></div>
                <div class="modal-actions">
                    <button class="big-btn quiet modal-cancel">Cancel</button>
                    <button class="big-btn modal-confirm"></button>
                </div>
            </div>
        `;
        overlay.querySelector(".modal-message").textContent = message;
        overlay.querySelector(".modal-confirm").textContent = confirmLabel;
        document.body.appendChild(overlay);

        function close(result) {
            document.body.removeChild(overlay);
            resolve(result);
        }
        overlay.querySelector(".modal-cancel").onclick = function() { close(false); };
        overlay.querySelector(".modal-confirm").onclick = function() { close(true); };
    });
}

/* Just telling the user something (it failed, or there was nothing to
   do): the message and one pink OK, no Cancel. Resolves once it's
   dismissed. The OK is a .modal-confirm, as in showConfirmModal, made
   pink by .notice. */
export function showNoticeModal(message, okLabel = "OK") {
    return new Promise(function(resolve) {
        const overlay = document.createElement("div");
        overlay.className = "modal-overlay";
        overlay.innerHTML = `
            <div class="modal-box">
                <div class="modal-message"></div>
                <div class="modal-actions">
                    <button class="big-btn modal-confirm notice"></button>
                </div>
            </div>
        `;
        overlay.querySelector(".modal-message").textContent = message;
        overlay.querySelector(".modal-confirm").textContent = okLabel;
        document.body.appendChild(overlay);
        overlay.querySelector(".modal-confirm").onclick = function() {
            document.body.removeChild(overlay);
            resolve();
        };
    });
}

/* A question with several answers, none of them destructive: one wide
   button each, stacked, then Cancel. choices: [{ label, value }].
   Resolves the chosen value, or null for Cancel. */
export function showChoiceModal(message, choices) {
    return new Promise(function(resolve) {
        const overlay = document.createElement("div");
        overlay.className = "modal-overlay";
        overlay.innerHTML = `
            <div class="modal-box">
                <div class="modal-message"></div>
                <div class="modal-choices"></div>
            </div>
        `;
        overlay.querySelector(".modal-message").textContent = message;
        const list = overlay.querySelector(".modal-choices");
        function close(result) {
            document.body.removeChild(overlay);
            resolve(result);
        }
        for (const choice of choices) {
            const button = document.createElement("button");
            button.className = "big-btn modal-choice";
            button.textContent = choice.label;
            button.onclick = function() { close(choice.value); };
            list.appendChild(button);
        }
        const cancel = document.createElement("button");
        cancel.className = "big-btn quiet modal-cancel";
        cancel.textContent = "Cancel";
        cancel.onclick = function() { close(null); };
        list.appendChild(cancel);
        document.body.appendChild(overlay);
    });
}

/* The schedule sheets live in scheduleSheets.js. */
export { showScheduleModal, showScheduleForWorkoutModal, showRescheduleModal } from "./scheduleSheets.js";

export function showExerciseReadOnlyModal(exercise) {
    return new Promise(function(resolve) {
        const overlay = document.createElement("div");
        overlay.className = "modal-overlay";
        overlay.innerHTML = `
            <div class="modal-form-box">
                <div class="modal-form-title">${escapeHtml(exercise.name)}</div>
                <div class="modal-tab-row tab-switch" role="tablist">
                    <button type="button" class="tab-switch-btn selected" data-tab="history" role="tab" aria-selected="true">History</button>
                    <button type="button" class="tab-switch-btn" data-tab="overview" role="tab" aria-selected="false">Overview</button>
                </div>
                <div class="modal-tab-body" data-body="history"></div>
                <div class="modal-tab-body" data-body="overview" hidden>${exerciseOverviewHtml(exercise)}</div>
                <div class="modal-actions">
                    <button class="big-btn quiet modal-cancel">Close</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        renderExerciseHistory(overlay.querySelector('[data-body="history"]'), exercise.id);
        // The line over the scrolling part gets a shadow once something has
        // gone under it (exercise-history.css .modal-tab-body.scrolled).
        for (const body of overlay.querySelectorAll(".modal-tab-body")) {
            body.addEventListener("scroll", function() {
                body.classList.toggle("scrolled", body.scrollTop > 0);
            }, { passive: true });
        }
        for (const tab of overlay.querySelectorAll(".modal-tab-row .tab-switch-btn")) {
            tab.onclick = function() {
                for (const t of overlay.querySelectorAll(".modal-tab-row .tab-switch-btn")) {
                    t.classList.toggle("selected", t === tab);
                    t.setAttribute("aria-selected", String(t === tab));
                }
                for (const body of overlay.querySelectorAll(".modal-tab-body")) {
                    body.hidden = body.dataset.body !== tab.dataset.tab;
                }
            };
        }
        overlay.querySelector(".modal-cancel").onclick = function() {
            document.body.removeChild(overlay);
            resolve();
        };
    });
}





export function showWeighInModal(options) {
    /* Add a weigh-in for any past day, or edit/delete an existing one.
       options:
       - entry:    { date, weightKg } to edit; omit to add (date picker shown)
       - byDate:   Map of YYYY-MM-DD → weightKg already logged, so adding
                   onto a logged day warns that it replaces that weight
       - todayIso: latest pickable date (no future weigh-ins)
       - onSave(date, kg) / onDelete(date): async; throw on failure, which
                   shows an inline error and keeps the modal open
       Resolves to true when something was saved or deleted, null on Cancel. */
    const entry = options.entry || null;
    const byDate = options.byDate;
    const todayIso = options.todayIso;

    return new Promise(function(resolve) {
        const overlay = document.createElement("div");
        overlay.className = "modal-overlay";
        overlay.innerHTML = `
            <div class="modal-form-box">
                <div class="modal-form-title">${entry ? "Edit Weigh-in" : "Add Weigh-in"}</div>
                ${entry ? `<div class="modal-form-subtitle">${escapeHtml(formatSessionDate(entry.date))}</div>` : ""}

                <div class="modal-inline-error" id="weighin-error" hidden></div>

                ${entry ? "" : `
                <div class="modal-field">
                    <label class="modal-field-label">Date <span class="required">*</span></label>
                    <input type="date" id="weighin-date">
                    <div class="modal-field-note" id="weighin-replaces" hidden></div>
                </div>`}

                <div class="modal-field">
                    <label class="modal-field-label">Weight (kg) <span class="required">*</span></label>
                    <input type="text" inputmode="decimal" autocomplete="off" id="weighin-kg">
                </div>

                <div class="modal-actions">
                    <button class="big-btn quiet modal-cancel">Cancel</button>
                    ${entry ? `<button class="big-btn modal-delete" id="weighin-delete">Delete</button>` : ""}
                    <button class="big-btn modal-add" id="weighin-save" disabled>Save</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        const dateInput = overlay.querySelector("#weighin-date");
        const kgInput = overlay.querySelector("#weighin-kg");
        const saveBtn = overlay.querySelector("#weighin-save");
        const deleteBtn = overlay.querySelector("#weighin-delete");
        const errorEl = overlay.querySelector("#weighin-error");
        const replacesEl = overlay.querySelector("#weighin-replaces");

        if (entry) {
            kgInput.value = entry.weightKg.toFixed(1);
        } else {
            dateInput.max = todayIso;
            // Yesterday by default: today is usually logged from the home tile.
            const [y, m, d] = todayIso.split("-").map(Number);
            dateInput.value = new Date(y, m - 1, d - 1).toLocaleDateString("en-CA");
        }

        function chosenDate() { return entry ? entry.date : dateInput.value; }
        function chosenKg() { return Number(kgInput.value.trim().replace(",", ".")); }

        function update() {
            errorEl.hidden = true;
            const date = chosenDate();
            const kg = chosenKg();
            saveBtn.disabled = !date || date > todayIso
                || !kgInput.value.trim() || !Number.isFinite(kg) || kg <= 0;
            if (replacesEl) {
                const existing = byDate.get(date);
                replacesEl.hidden = existing === undefined;
                if (existing !== undefined) replacesEl.textContent = `Replaces the ${existing.toFixed(1)} kg already logged that day.`;
            }
        }
        kgInput.oninput = update;
        if (dateInput) dateInput.oninput = update;
        update();

        function close(result) {
            document.body.removeChild(overlay);
            resolve(result);
        }

        async function run(btn, busyLabel, action) {
            const label = btn.textContent;
            btn.disabled = true;
            btn.textContent = busyLabel;
            try {
                await action();
            } catch (e) {
                errorEl.textContent = "Couldn't save. Check your connection and try again.";
                errorEl.hidden = false;
                btn.disabled = false;
                btn.textContent = label;
                return;
            }
            close(true);
        }

        overlay.querySelector(".modal-cancel").onclick = function() { close(null); };

        // Out of range says so here, as the profile form does; the server
        // checks the same (20 to 500 kg once rounded to one decimal).
        saveBtn.onclick = function() {
            if (saveBtn.disabled) return;
            if (!bodyWeightInRange(chosenKg())) {
                errorEl.textContent = BODY_WEIGHT_RANGE_MESSAGE;
                errorEl.hidden = false;
                return;
            }
            run(saveBtn, "Saving…", function() { return options.onSave(chosenDate(), chosenKg()); });
        };

        kgInput.onkeydown = function(e) {
            if (e.key === "Enter") saveBtn.onclick();
        };

        // Two taps: the first asks, the second deletes.
        if (deleteBtn) {
            deleteBtn.onclick = function() {
                if (deleteBtn.dataset.armed !== "yes") {
                    deleteBtn.dataset.armed = "yes";
                    deleteBtn.textContent = "Tap to confirm";
                    return;
                }
                run(deleteBtn, "Deleting…", function() { return options.onDelete(entry.date); });
            };
        }

    });
}
