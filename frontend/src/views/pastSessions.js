import { state, findWorkout, clearCurrentSession } from "../state.js";
import { fetchSessionsPage, deleteSession, assertGone } from "../api.js";
import { formatSessionDate, formatDuration, escapeHtml, formatCount } from "../utils/format.js";
import { STOPWATCH_ICON } from "../components/restTimer.js";
import { clearNavGuard } from "../components/bottomNav.js";
import { showConfirmModal, showNoticeModal } from "../components/modals.js";
import { createMoreButton } from "../components/actionMenu.js";
import { viewWorkout } from "./workoutDetail.js";
import { viewSessionSummary } from "./summary.js";
import { setRoute } from "../router.js";

/* A workout's past sessions, newest first, by month: a card per month,
   a row per session with its day, sets and volume (Best volume on the
   one with the most), how long it took, and a ⋮ to delete it.
   onBack: where Back goes (default the workout's page; the workout list's
   ⋮ passes its own, and Back then says Workouts). */
export async function viewPastSessions(workoutId, onBack) {
    clearNavGuard();
    const back = onBack || function() { viewWorkout(workoutId); };
    const workout = findWorkout(workoutId);
    setRoute(`#/workouts/${workoutId}/sessions`);

    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="past-sessions-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> ${onBack ? "Workouts" : escapeHtml(workout.name)}</button>
        </div>
        <h2 class="page-title past-title">Past sessions</h2>
        <div class="past-sub" id="past-sub">${escapeHtml(workout.name)}</div>
        <div id="session-list"></div>
        <button type="button" class="btn-secondary past-older" id="load-more-sessions" hidden>Show older sessions</button>
    `;

    document.getElementById("past-sessions-back-btn").onclick = back;

    let nextPage = 0;
    let lastMonth = null;   // the month card rows are going into
    let monthCard = null;
    const loadMoreBtn = document.getElementById("load-more-sessions");
    const sessionList = document.getElementById("session-list");

    async function loadSessionPage() {
        const pageData = await fetchSessionsPage(workout.id, nextPage, 10);
        if (nextPage === 0) {
            const n = pageData.totalElements;
            document.getElementById("past-sub").textContent = `${workout.name} · ${n} ${n === 1 ? "session" : "sessions"}`;
        }
        if (nextPage === 0 && pageData.content.length === 0) {
            sessionList.innerHTML = `<div class="empty-sessions">No previous sessions yet.</div>`;
            return;
        }
        for (const session of pageData.content) {
            const [y, m, d] = session.date.split("-").map(Number);
            const day = new Date(y, m - 1, d);
            const month = `${y}-${m}`;
            if (month !== lastMonth) {
                lastMonth = month;
                const label = document.createElement("div");
                label.className = "section-label";
                label.innerHTML = `${day.toLocaleDateString("en-GB", { month: "long", year: "numeric" })} <span class="section-count"></span>`;
                monthCard = document.createElement("div");
                monthCard.className = "past-card";
                sessionList.append(label, monthCard);
            }
            const row = document.createElement("div");
            row.className = "session-row";
            row.dataset.id = session.id;
            // How long it took as the stopwatch read it ("12:11", "1:02:03");
            // none for sessions from before it was recorded.
            const length = session.durationSeconds != null ? formatDuration(session.durationSeconds) : null;
            const sets = `${session.sets} ${session.sets === 1 ? "set" : "sets"}`;
            const volume = session.volume > 0 ? ` · ${formatCount(Math.round(session.volume))} kg` : "";
            row.innerHTML = `
                <span class="session-day" aria-hidden="true">
                    <span class="session-dow">${day.toLocaleDateString("en-GB", { weekday: "short" })}</span>
                    <span class="session-dnum">${d}</span>
                </span>
                <span class="session-date">
                    <span class="session-main">${sets}${volume}${session.bestVolume ? ` <span class="best-tag">Best volume</span>` : ""}</span>
                    <span class="session-sub">${length ? `${STOPWATCH_ICON}<span class="session-length">${length}</span>` : session.finished ? "No time recorded" : "Not finished"}</span>
                </span>`;
            row.setAttribute("aria-label", formatSessionDate(session.date));
            row.onclick = function() {
                viewSessionSummary(workoutId, session.id, session.date, function() { viewPastSessions(workoutId, onBack); });
            };

            const more = createMoreButton(`Options for the session from ${formatSessionDate(session.date)}`, function() {
                return [{ label: "Delete session", danger: true, onSelect: function() { removeSession(session); } }];
            });
            more.classList.add("plain");
            row.appendChild(more);

            monthCard.appendChild(row);
            const count = monthCard.previousElementSibling.querySelector(".section-count");
            count.textContent = monthCard.children.length;
        }
        nextPage++;
        loadMoreBtn.hidden = pageData.last;
    }

    async function removeSession(session) {
        const confirmed = await showConfirmModal(
            `Delete the session from ${formatSessionDate(session.date)}? Its sets are removed permanently.`,
            "Delete"
        );
        if (!confirmed) return;
        try {
            assertGone(await deleteSession(session.id));
        } catch (e) {
            await showNoticeModal("Couldn't delete it. Check your connection and try again.");
            return;
        }
        if (state.currentSessionId === session.id) clearCurrentSession();
        viewPastSessions(workoutId, back);
    }

    loadMoreBtn.onclick = loadSessionPage;
    await loadSessionPage();
}
