import { fetchBodyWeightSummary, logBodyWeight } from "../../api.js";
import { renderBodyWeightPage } from "../bodyweight.js";
import { bodyWeightInRange, BODY_WEIGHT_RANGE_SHORT } from "../../config.js";
import { todayIso, daysBetween } from "../../utils/dates.js";
import { formatOrdinalDate } from "../../utils/format.js";
import { warmHome } from "./warm.js";

/* Home's Bodyweight tile: the latest weigh-in, the week's change, and
   logging today's weight in place. */

// Latest summary, kept for the input's "last time" hint.
let weightSummary = null;

// A tap this soon after editing ended is the tap that ended it (Save, or
// the tile around the input): it isn't a new one.
const JUST_ENDED_MS = 400;

/* Inline logging, today only. Log Weight swaps the number for an empty
   input (last weight as a grey hint) with the keyboard up; tapping out or
   Return saves. Empty or not above 0 cancels, so a stray tap never logs
   anything. A failed save shows a retry line under the weight. */
export function wireWeightLogging() {
    const valueEl = document.getElementById("home-weight-value");
    const input = document.getElementById("home-weight-input");
    const btn = document.getElementById("home-log-weight-btn");
    const errorBtn = document.getElementById("home-weight-error");
    const rangeEl = document.getElementById("home-weight-range");
    let editing = false;
    let endedAt = 0;   // when editing last ended (see btn.onclick)
    let pendingKg = null;

    function startEditing() {
        editing = true;
        rangeEl.hidden = true;
        const last = weightSummary && weightSummary.latest;
        input.value = "";
        input.placeholder = last ? last.weightKg.toFixed(1) : "0.0";
        valueEl.hidden = true;
        input.hidden = false;
        btn.textContent = "✓ Save";
        btn.classList.add("save");
        input.focus();   // inside the tap, so iOS opens the keyboard
    }

    function stopEditing() {
        editing = false;
        endedAt = Date.now();
        input.hidden = true;
        valueEl.hidden = false;
        btn.textContent = "+ Log today";
        btn.classList.remove("save");
    }

    async function save(kg) {
        pendingKg = kg;
        valueEl.textContent = kg.toFixed(1);
        errorBtn.hidden = true;
        // The week's change belonged to the old number; it comes back with
        // the refreshed summary once this saves.
        document.getElementById("home-weight-trend").hidden = true;
        try {
            await logBodyWeight(todayIso(), kg);
        } catch (e) {
            errorBtn.hidden = false;
            return;
        }
        pendingKg = null;
        loadBodyWeight();
        // The change emptied what api.js keeps: load the rest again so
        // Home opens filled next time too.
        warmHome();
    }

    btn.onclick = function() {
        // Tapping Save blurs the input first, which already saved; ignore the
        // click that follows rather than reopening the input.
        if (editing) { input.blur(); return; }
        if (Date.now() - endedAt < JUST_ENDED_MS) return;
        startEditing();
    };

    input.onkeydown = function(e) {
        if (e.key === "Enter") input.blur();
        if (e.key === "Escape") { input.value = ""; input.blur(); }
    };

    /* A number out of the server's range (20 to 500 kg once rounded) isn't
       saved: the tile keeps its weight and says why until the next try. */
    input.onblur = function() {
        if (!editing) return;
        const kg = Number(input.value.trim().replace(",", "."));
        stopEditing();
        if (!(input.value.trim() && Number.isFinite(kg) && kg > 0)) return;
        if (!bodyWeightInRange(kg)) {
            rangeEl.textContent = BODY_WEIGHT_RANGE_SHORT;
            rangeEl.hidden = false;
            return;
        }
        save(kg);
    };

    errorBtn.onclick = function() {
        if (pendingKg !== null) save(pendingKg);
    };

    // The rest of the tile opens the history page. Its own buttons and the
    // input keep their jobs, and a tap that just ended editing is ignored.
    const tile = document.getElementById("home-weight-tile");
    tile.onclick = function(e) {
        if (editing || e.target.closest("button, input")) return;
        if (Date.now() - endedAt < JUST_ENDED_MS) return;
        renderBodyWeightPage({ from: "home" });
    };
    tile.onkeydown = function(e) {
        if (e.target === tile && e.key === "Enter") renderBodyWeightPage({ from: "home" });
    };
}

/* Fills the Bodyweight tile. Badge: TODAY / 1D AGO / 2D AGO / 3D AGO (short:
   YESTERDAY or "2 DAYS AGO" would squeeze the title at 390px); from 4 days
   old it's replaced by a "Last logged 24th Oct" note. Leaves the
   placeholders if the request fails or the tile is gone. */
export async function loadBodyWeight() {
    let summary;
    try {
        summary = await fetchBodyWeightSummary(todayIso());
    } catch (e) {
        return;
    }
    showBodyWeight(summary);
}

export function showBodyWeight(summary) {
    const valueEl = document.getElementById("home-weight-value");
    if (!valueEl) return;
    weightSummary = summary;

    const badge = document.getElementById("home-weight-badge");
    const trend = document.getElementById("home-weight-trend");
    const note = document.getElementById("home-weight-note");
    badge.className = "home-tile-badge";
    badge.hidden = false;
    note.hidden = true;
    trend.hidden = true;

    const latest = summary.latest;
    if (!latest) {
        valueEl.textContent = "–";
        badge.textContent = "No log";
        return;
    }
    valueEl.textContent = latest.weightKg.toFixed(1);

    const days = daysBetween(latest.date, todayIso());
    if (days === 0) {
        badge.textContent = "Today";
        badge.classList.add("logged");
    } else if (days <= 3) {
        badge.textContent = `${days}d ago`;
    } else {
        badge.hidden = true;
        note.textContent = `Last logged ${formatOrdinalDate(latest.date)}`;
        note.hidden = false;
    }

    const change = summary.weekChange;
    if (change !== null) {
        trend.className = "home-tile-trend" + (change < 0 ? " down" : "");
        trend.textContent = change === 0
            ? "No change this week"
            : `${change < 0 ? "▼" : "▲"} ${Math.abs(change).toFixed(1)} kg this week`;
        trend.hidden = false;
    }
}
