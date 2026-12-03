import { fetchExercise } from "../../api.js";
import { highlightTab } from "../../components/bottomNav.js";
import { viewSessionSummary } from "../summary.js";
import { sessionSummaryRoute } from "../../utils/routes.js";
import { renderExercisePage } from "../exercisePage.js";
import { escapeHtml, formatDayDate, setText } from "../../utils/format.js";
import { setCount, duration, workoutName } from "./text.js";

/* --- Latest PR and Last session rows ---
   Latest PR: the newest ★ on any exercise's History tab, its date by the
   label so the value gets the whole line: "Bench Press · 85 kg × 5", or
   for a one-sided exercise each side that set it, "L 20 kg × 8 · R 18 kg
   × 8". Only the name gives way (…); the numbers always show.
   backToHome: where their pages' Back goes (passed in, as this module
   can't import home.js without a loop). */
export function showLatestPr(pr, backToHome) {
    const row = document.getElementById("home-pr-row");
    if (!row) return;
    if (!pr) {
        setRow(row, false);
        document.getElementById("home-pr-label").textContent = "Latest PR";
        document.getElementById("home-pr-value").textContent = "None yet: log a workout to set one";
        return;
    }
    const sides = pr.sides.map(function(side) {
        const one = setText(side, pr.logType);
        return pr.sides.length > 1 || side.side ? `${side.side === "LEFT" ? "L" : "R"} ${one}` : one;
    }).join(" · ");
    document.getElementById("home-pr-label").textContent = `Latest PR · ${formatDayDate(pr.date)}`;
    document.getElementById("home-pr-value").innerHTML =
        `<span class="home-row-name">${escapeHtml(pr.exerciseName)}</span><span class="home-row-nums"> · ${sides}</span>`;
    row.setAttribute("aria-label", `Latest PR, ${formatDayDate(pr.date)}: ${pr.exerciseName}, ${sides}. Open its history`);
    setRow(row, true, function() { openPrHistory(pr.exerciseId, backToHome); });
}


async function openPrHistory(exerciseId, backToHome) {
    let exercise;
    try {
        exercise = await fetchExercise(exerciseId);
    } catch (e) {
        return;   // offline or gone: stay on Home
    }
    highlightTab("exercises");
    renderExercisePage(exercise, {
        routeFor: id => `#/exercises/${id}`,
        tab: "history",
        onBack: backToHome
    });
}

/* Last session: "Pull Day · Sat 15 Nov", then "14 sets · 52 min" (no
   length without a stopwatch time) → its summary, Back to Home. */
export function showLastSession(last, sets, backToHome) {
    const row = document.getElementById("home-last-row");
    if (!row) return;
    const value = document.getElementById("home-last-value");
    const stats = document.getElementById("home-last-stats");
    if (!last) {
        setRow(row, false);
        value.textContent = "No workouts yet";
        stats.textContent = "";
        return;
    }
    const name = workoutName(last.workoutId);
    value.innerHTML = `<span class="home-row-name">${escapeHtml(name)}</span><span class="home-row-nums"> · ${formatDayDate(last.date)}</span>`;
    stats.textContent = setCount(sets) + (last.durationSeconds ? ` · ${duration(last.durationSeconds)}` : "");
    row.setAttribute("aria-label", `Last session: ${name}, ${formatDayDate(last.date)}, ${stats.textContent}. Open its summary`);
    setRow(row, true, function() {
        viewSessionSummary(last.workoutId, last.id, last.date, backToHome,
            `${sessionSummaryRoute(last.workoutId, last.id, last.date)}&back=home`);
    });
}

// A row with something to open is a live button with a ›; without, muted.
function setRow(row, opens, onOpen) {
    row.classList.toggle("none", !opens);
    row.disabled = !opens;
    row.onclick = opens ? onOpen : null;
    if (!opens) row.removeAttribute("aria-label");
}
