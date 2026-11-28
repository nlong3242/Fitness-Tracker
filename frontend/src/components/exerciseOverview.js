import { fetchExerciseHistory, fetchExerciseHistoryCount } from "../api.js";
import { logTypeLabel } from "../config.js";
import { escapeHtml, formatCategoryLabel } from "../utils/format.js";
import { bestSetSummary } from "./exerciseHistory.js";

/* An exercise's Overview, read-only. On the exercise page (views/
   exercisePage.js) it starts with three tiles about you (opts.stats,
   filled by fillOverviewStats): Best set, Last time, Done n times. Then:
   How to do it (the cues, one numbered step a line), Muscles worked (the
   primary and secondary muscle groups, in boxes like the edit form's;
   a past session's copy has no secondary ones), Details (category, type,
   equipment, level, how it's logged, unilateral, in a grid of small
   boxes), the other names a built-in goes by, and the user's note. Also
   in the live workout's exercise popup (modals.js), without the tiles:
   its History tab is right beside it. */
export function exerciseOverviewHtml(exercise, opts) {
    const cues = (exercise.cues || "").split("\n").map(s => s.trim()).filter(Boolean);
    const box = (label, value, extra) => `
            <div class="exo-box">
                <span class="exo-box-label">${label}</span>
                <span class="exo-box-value">${value}</span>${extra || ""}
            </div>`;
    const details = [
        ["Category", exercise.category ? escapeHtml(formatCategoryLabel(exercise.category)) : null],
        ["Type", exercise.exerciseType ? escapeHtml(exercise.exerciseType) : null],
        ["Equipment", exercise.equipment ? escapeHtml(exercise.equipment) : none()],
        ["Level", exercise.level ? escapeHtml(exercise.level) : null],
        ["Logged as", exercise.logType ? escapeHtml(logTypeLabel(exercise.logType)) : null, pendingHtml(exercise)],
        ["Unilateral", exercise.unilateral === true ? "Yes" : "No"]
    ].filter(([, v]) => v !== null);
    const foot = [
        exercise.alsoCalled ? `Also called: ${escapeHtml(exercise.alsoCalled)}` : "",
        exercise.builtIn === true ? "Built-in" : exercise.builtIn === false ? "Custom" : ""
    ].filter(Boolean).join(" · ");

    return `
        ${opts && opts.stats ? `
        <h3 class="exe-label exo-sec">You</h3>
        <div class="exo-stats" id="exo-stats">
            ${statTile("best", "Best set", "…", "")}
            ${statTile("last", "Last time", "…", "")}
            ${statTile("done", "Done", "…", "")}
        </div>` : ""}
        <h3 class="exe-label exo-sec">How to do it</h3>
        ${cues.length
            ? `<ol class="exo-steps">${cues.map(c => `<li>${escapeHtml(c)}</li>`).join("")}</ol>`
            : `<p class="exo-empty">No cues yet.</p>`}
        <h3 class="exe-label exo-sec">Muscles worked</h3>
        ${box("Primary muscle groups", musclesHtml(exercise.primaryMuscleGroups))}
        ${exercise.secondaryMuscleGroups !== undefined ? box("Secondary muscle groups", musclesHtml(exercise.secondaryMuscleGroups)) : ""}
        <h3 class="exe-label exo-sec">Details</h3>
        <div class="exo-grid">${details.map(([l, v, extra]) => box(l, v, extra)).join("")}</div>
        ${foot ? `<p class="exo-foot">${foot}</p>` : ""}
        ${exercise.notes ? `
        <h3 class="exe-label exo-sec">My notes</h3>
        <p class="exo-notes">${escapeHtml(exercise.notes)}</p>` : ""}
    `;
}

function statTile(key, label, value, sub) {
    return `
            <div class="exo-stat" data-stat="${key}">
                <span class="exo-stat-label">${label}</span>
                <span class="exo-stat-value">${value}</span>
                <span class="exo-stat-sub">${sub}</span>
            </div>`;
}

/* Fills the tiles once History's first page (its records and newest
   session) and the count of sessions arrive. A failed request leaves a
   dash. Left for another page meanwhile: nothing to fill. */
export async function fillOverviewStats(root, exerciseId) {
    let history = null, count = null;
    try {
        [history, count] = await Promise.all([fetchExerciseHistory(exerciseId, 0, 1), fetchExerciseHistoryCount(exerciseId)]);
    } catch (e) {
        // dashes below
    }
    const stats = root.querySelector("#exo-stats");
    if (!stats || !stats.isConnected) return;
    const set = (key, value, sub) => {
        const tile = stats.querySelector(`[data-stat="${key}"]`);
        tile.querySelector(".exo-stat-label").textContent = key === "best" && best ? best.label : tile.querySelector(".exo-stat-label").textContent;
        tile.querySelector(".exo-stat-value").innerHTML = value;
        tile.querySelector(".exo-stat-sub").textContent = sub;
    };
    const best = history ? bestSetSummary(history.records) : null;
    if (!history || count === null) {
        for (const k of ["best", "last", "done"]) set(k, "–", "");
        return;
    }
    set("best", best ? best.value : "–", best ? (best.side ? `${best.side} · ` : "") + dayMonth(best.date) : "No sets yet");
    const last = history.sessions[0];
    set("last", last ? weekday(last.date) : "Never", last ? dayMonth(last.date) : "");
    set("done", String(count.sessions), count.sessions === 1 ? "time" : "times");
}

// "Today", "Yesterday", or "Sat".
function weekday(iso) {
    const today = new Date().toLocaleDateString("en-CA");
    const d = new Date(today + "T00:00");
    d.setDate(d.getDate() - 1);
    if (iso === today) return "Today";
    if (iso === d.toLocaleDateString("en-CA")) return "Yesterday";
    const [y, m, day] = iso.split("-").map(Number);
    return new Date(y, m - 1, day).toLocaleDateString("en-GB", { weekday: "short" });
}

// "22 Nov", with the year when it isn't this one.
function dayMonth(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    const opts = { day: "numeric", month: "short" };
    if (y !== new Date().getFullYear()) opts.year = "numeric";
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", opts);
}

/* "Time after your current workout" under Logged as while a change waits
   for the open workout to end. */
function pendingHtml(exercise) {
    return exercise.pendingLogType
        ? `<span class="exo-pending">${escapeHtml(logTypeLabel(exercise.pendingLogType))} after your current workout</span>`
        : "";
}

function none() {
    return `<span class="exo-empty">None</span>`;
}

function musclesHtml(text) {
    return text ? escapeHtml(text) : none();
}
