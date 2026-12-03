import { escapeHtml, formatCount, formatDecimal, formatDuration, formatMetres } from "../utils/format.js";
import { logColumns } from "../config.js";
import { alignPageStrips } from "../utils/pageStrip.js";

// Exercises with sets, sets, reps and volume (weight × reps): the finish
// review's stat boxes and the summary's.
export function totalsOf(exercises) {
    const totals = { exercises: 0, sets: 0, reps: 0, volume: 0 };
    for (const exercise of exercises) {
        if (exercise.sets.length > 0) totals.exercises++;
        for (const set of exercise.sets) {
            totals.sets++;
            totals.reps += set.reps || 0;
            totals.volume += (set.weight || 0) * (set.reps || 0);
        }
    }
    return totals;
}

/* The live workout's last page, after Next on the last exercise: the
   totals so far in one card (Sets, Reps, Volume, Exercises with sets),
   then a row per exercise with its sets and its best one; one with no
   sets is faded and says it's left out. A row goes back to its exercise;
   Finish Workout is fixed at the bottom. The page above it (activeWorkout)
   keeps the title, the stopwatch and the menu, and pins them with the
   totals (statsTarget, in its pinned top); without one the totals go
   first in target. */
export function renderFinishReview(target, workout, { onExerciseClick, onFinish, statsTarget = null }) {
    const exercises = workout.exercises;
    const { sets, reps, volume, exercises: withSets } = totalsOf(exercises);
    const stat = (label, value) => `
        <div class="stat-box">
            <div class="stat-label">${label}</div>
            <div class="stat-value">${value}</div>
        </div>`;

    const statsHtml = `
        <div class="summary-stats finish-stats">
            ${stat("Sets", sets)}
            ${stat("Reps", reps)}
            ${stat("Volume", `${formatCount(volume)}<span class="stat-unit">kg</span>`)}
            ${stat("Exercises", `${withSets}<span class="stat-unit">of ${exercises.length}</span>`)}
        </div>`;
    if (statsTarget) statsTarget.innerHTML = statsHtml;
    target.innerHTML = `
        ${statsTarget ? "" : statsHtml}
        <div class="section-label">Exercises</div>
        <div class="finish-rows" id="finish-rows">
            ${exercises.map((exercise, i) => {
                const n = exercise.sets.length;
                return `
                <button type="button" class="finish-row${n === 0 ? " none" : ""}" data-index="${i}">
                    <span class="finish-row-text">
                        <span class="finish-row-name">${escapeHtml(exercise.name)}</span>
                        <span class="finish-row-sub">${n === 0 ? "No sets, left out" : `Best ${escapeHtml(bestOf(exercise))}`}</span>
                    </span>
                    <span class="finish-row-count">${n === 0 ? "" : `${n} ${n === 1 ? "set" : "sets"}`}</span>
                </button>`;
            }).join("")}
        </div>
        <div class="summary-finish-footer page-strip">
            <div class="summary-finish-bar">
                <button class="big-btn floating" id="summary-finish-btn">Finish Workout</button>
            </div>
        </div>
    `;
    alignPageStrips();
    target.querySelector("#summary-finish-btn").onclick = onFinish;
    for (const row of target.querySelectorAll(".finish-row")) {
        row.onclick = function() { onExerciseClick(exercises[Number(row.dataset.index)]); };
    }
}

/* Its best set, by what it logs: the heaviest (then most reps) as
   "85 × 6", "12 reps" with no weight (either with " · RIR 2" when recorded), the longest time or distance, and
   for a carry the heaviest (then longest) as "100 kg × 40 m", and for a
   hold the heaviest (then longest) as "20 kg × 0:45". */
function bestOf(exercise) {
    const columns = logColumns(exercise.logType);
    const s = exercise.sets;
    if (columns.includes("metres")) {
        const best = s.reduce((a, b) => (b.weight > a.weight
            || (b.weight === a.weight && (b.distanceKm || 0) > (a.distanceKm || 0))) ? b : a);
        return `${formatDecimal(best.weight)} kg × ${formatMetres(best.distanceKm)} m`;
    }
    if (exercise.logType === "WEIGHT_TIME") {
        const best = s.reduce((a, b) => (b.weight > a.weight
            || (b.weight === a.weight && (b.durationSeconds || 0) > (a.durationSeconds || 0))) ? b : a);
        return best.weight > 0 ? `${formatDecimal(best.weight)} kg × ${formatDuration(best.durationSeconds)}`
            : formatDuration(best.durationSeconds);
    }
    if (columns.includes("km") && s.some(x => x.distanceKm != null)) {
        const best = Math.max(...s.map(x => x.distanceKm || 0));
        return `${formatDecimal(best)} km`;
    }
    if (columns.includes("time")) {
        return formatDuration(Math.max(...s.map(x => x.durationSeconds || 0)));
    }
    const best = s.reduce((a, b) => (b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps)) ? b : a);
    const rir = best.rir != null ? ` · RIR ${best.rir}` : "";
    return (best.weight > 0 ? `${formatDecimal(best.weight)} × ${best.reps}` : `${best.reps} reps`) + rir;
}
