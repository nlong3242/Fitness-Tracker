import { clearNavGuard } from "../components/bottomNav.js";
import { setRoute } from "../router.js";
import { backToHome } from "./home.js";
import { fetchBodyWeightHistory, logBodyWeight, deleteBodyWeight } from "../api.js";
import { showWeighInModal, showConfirmModal, showNoticeModal } from "../components/modals.js";
import { lineChartHtml } from "../components/lineChart.js";
import { createMoreButton } from "../components/actionMenu.js";
import { alignPinnedHead } from "../utils/pageStrip.js";

/* Bodyweight history — opened from the Bodyweight tile on Home or from
   Settings. A card with the latest weight, the change over the chosen
   range (1W / 1M / 3M / All) and its chart; then every weigh-in by month,
   newest first, a card each, with the change since the one before. Tap a
   row (or its ⋮ → Edit) to fix it, ⋮ → Delete to remove it; the + in the
   corner fills in a missed day. Back and the title with its + stay
   pinned (layout/page.css .pinned-head, with its line); the rest scrolls. */

const RANGES = [
    { key: "1W", days: 7 },
    { key: "1M", days: 30 },
    { key: "3M", days: 90 },
    { key: "All", days: null },
];

let range = "1M";   // kept while the app is open
/* Where Back goes: "home" (Home's tile) or "settings". Every opening says
   which; a redraw of the page (no options) or a reload on it keeps it. */
const FROM_KEY = "fitness.bodyweightFrom";
function readFrom() {
    try { return sessionStorage.getItem(FROM_KEY) === "settings" ? "settings" : "home"; } catch (e) { return "home"; }
}
let from = readFrom();

// options.from: "home" or "settings", where it was opened from.
export async function renderBodyWeightPage(options) {
    if (options && options.from) {
        from = options.from;
        try { sessionStorage.setItem(FROM_KEY, from); } catch (e) { /* kept for this visit only */ }
    }
    clearNavGuard();
    setRoute("#/bodyweight");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="pinned-head bw-pinned">
        <div class="page-actions page-top task-flow">
            <button type="button" class="back-link" id="bw-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> ${from === "settings" ? "Settings" : "Home"}</button>
        </div>
        <div class="tab-head bw-head">
            <h2 class="page-title">Bodyweight</h2>
            <button type="button" class="tab-head-btn bw-add" id="bw-add-btn" aria-label="Add a weigh-in">+</button>
        </div>
        </div>
        <div class="bw-chart-panel">
            <div class="bw-now">
                <span class="bw-now-col">
                    <span class="bw-label">Now</span>
                    <span class="bw-big" id="bw-latest">–</span>
                </span>
                <span class="bw-now-col right">
                    <span class="bw-label" id="bw-change-label"></span>
                    <span class="bw-chart-change" id="bw-change"></span>
                </span>
            </div>
            <div class="bw-ranges" role="group" aria-label="Chart range">
                ${RANGES.map(r => `<button type="button" class="bw-range" data-range="${r.key}">${r.key}</button>`).join("")}
            </div>
            <div id="bw-chart"></div>
        </div>
        <div id="bw-list"><p class="bw-empty">Loading…</p></div>
    `;
    alignPinnedHead(container.querySelector(".pinned-head"));
    document.getElementById("app-scroll").scrollTo(0, 0);
    document.getElementById("bw-back-btn").onclick = async function() {
        if (from === "settings") {
            const { renderSettingsPage } = await import("./settings.js");
            renderSettingsPage();
        } else {
            // Opened from Home's tile: back to the day it showed.
            backToHome();
        }
    };

    let entries;
    try {
        entries = await fetchBodyWeightHistory();
    } catch (e) {
        if (!document.getElementById("bw-list")) return;
        document.getElementById("bw-list").innerHTML =
            `<p class="bw-empty">Couldn't load your weigh-ins. Check your connection and try again.</p>`;
        return;
    }
    if (!document.getElementById("bw-list")) return;   // navigated away meanwhile

    const today = localIso(new Date());
    const byDate = new Map(entries.map(e => [e.date, e.weightKg]));

    function openModal(entry) {
        showWeighInModal({
            entry,
            byDate,
            todayIso: today,
            onSave: (date, kg) => logBodyWeight(date, kg),
            onDelete: date => deleteBodyWeight(date),
        }).then(function(changed) {
            if (changed) renderBodyWeightPage();
        });
    }

    document.getElementById("bw-add-btn").onclick = function() { openModal(null); };

    async function remove(entry) {
        const confirmed = await showConfirmModal(`Delete the weigh-in from ${rowDate(entry.date)}?`, "Delete");
        if (!confirmed) return;
        try { await deleteBodyWeight(entry.date); } catch (e) {
            await showNoticeModal("Couldn't delete it. Check your connection and try again.");
            return;
        }
        renderBodyWeightPage();
    }

    for (const btn of document.querySelectorAll(".bw-range")) {
        btn.onclick = function() {
            range = btn.dataset.range;
            showChart(entries, today);
        };
    }
    const latest = entries[entries.length - 1];
    document.getElementById("bw-latest").innerHTML = latest
        ? `${latest.weightKg.toFixed(1)}<span class="bw-unit">kg</span>` : "–";
    showChart(entries, today);
    showList(entries, openModal, remove);
}

function showChart(entries, today) {
    for (const btn of document.querySelectorAll(".bw-range")) {
        btn.classList.toggle("selected", btn.dataset.range === range);
    }
    // The range's last N days, or from the first weigh-in if that's later
    // (so a short history fills the width), up to today. Entries are oldest
    // first; ISO dates compare as text.
    const days = RANGES.find(r => r.key === range).days;
    const rangeStart = days === null ? "" : addDays(today, -(days - 1));
    const first = entries.length > 0 ? entries[0].date : "";
    const from = first > rangeStart ? first : rangeStart;
    const shown = entries.filter(e => e.date >= from);
    // Fewer than 2 in range only happens with a set number of days: All
    // shows every weigh-in.
    const missing = entries.length < 2 ? "Log a couple of days to see a chart."
        : `${shown.length === 0 ? "No weigh-ins" : "Only 1 weigh-in"} in the last ${days} days.`;
    // The change over the range, by the latest weight (green: down).
    const label = { "1W": "This week", "1M": "This month", "3M": "3 months", All: "Since the first" }[range];
    const change = shown.length < 2 ? null
        : Math.round((shown[shown.length - 1].weightKg - shown[0].weightKg) * 10) / 10;
    document.getElementById("bw-change-label").textContent = change === null ? "" : label;
    const changeEl = document.getElementById("bw-change");
    changeEl.textContent = change === null ? "" : change === 0 ? "No change" : `${change > 0 ? "+" : "−"}${Math.abs(change).toFixed(1)} kg`;
    changeEl.classList.toggle("down", change !== null && change < 0);
    document.getElementById("bw-chart").innerHTML = shown.length < 2
        ? `<p class="chart-empty">${missing}</p>`
        : chartHtml(shown, from, today);
}

function chartHtml(points, fromIso, toIso) {
    const first = points[0], last = points[points.length - 1];
    const kgs = points.map(p => p.weightKg);
    return lineChartHtml({
        head: {
            left: `${Math.max(...kgs).toFixed(1)} high · ${Math.min(...kgs).toFixed(1)} low`,
            right: "",
        },
        lines: [{ points: points.map(p => ({ date: p.date, value: p.weightKg })) }],
        fromIso, toIso,
        minSpan: 1,
        label: `Weight from ${first.weightKg.toFixed(1)} to ${last.weightKg.toFixed(1)} kg`,
    });
}

function showList(entries, openModal, remove) {
    const list = document.getElementById("bw-list");
    if (entries.length === 0) {
        list.innerHTML = `<p class="bw-empty">No weigh-ins yet. Log today's from the Home page, or tap + to add a past day.</p>`;
        return;
    }
    // Newest first; each change is against the weigh-in before it.
    const rows = entries.map((e, i) => ({
        ...e,
        change: i > 0 ? Math.round((e.weightKg - entries[i - 1].weightKg) * 10) / 10 : null,
    })).reverse();

    // A month label with its count, then a card of its rows.
    const months = [];
    for (const r of rows) {
        const m = monthLabel(r.date);
        if (months.length === 0 || months[months.length - 1].label !== m) months.push({ label: m, rows: [] });
        months[months.length - 1].rows.push(r);
    }
    list.innerHTML = months.map(m => `
        <div class="section-label bw-month">${m.label} <span class="section-count">${m.rows.length}</span></div>
        <div class="bw-rows">${m.rows.map(r => {
            const d = parse(r.date);
            const change = r.change === null ? ""
                : r.change === 0 ? "±0"
                : `${r.change > 0 ? "+" : "−"}${Math.abs(r.change).toFixed(1)}`;
            return `
            <div class="bw-row" data-date="${r.date}" role="button" tabindex="0" aria-label="${rowDate(r.date)}">
                <span class="bw-day" aria-hidden="true">
                    <span class="bw-dow">${d.toLocaleDateString("en-GB", { weekday: "short" })}</span>
                    <span class="bw-dnum">${d.getDate()}</span>
                </span>
                <span class="bw-row-kg">${r.weightKg.toFixed(1)}<span class="bw-row-unit">kg</span></span>
                <span class="bw-row-change${r.change < 0 ? " down" : ""}">${change}</span>
            </div>`;
        }).join("")}</div>`).join("");

    for (const row of list.querySelectorAll(".bw-row")) {
        const entry = entries.find(e => e.date === row.dataset.date);
        row.onclick = function() { openModal(entry); };
        row.onkeydown = function(e) { if (e.key === "Enter" && e.target === row) openModal(entry); };
        const more = createMoreButton(`Options for the weigh-in from ${rowDate(entry.date)}`, function() {
            return [
                { label: "Edit weigh-in", onSelect: function() { openModal(entry); } },
                { label: "Delete", danger: true, onSelect: function() { remove(entry); } }
            ];
        });
        more.classList.add("plain");
        row.appendChild(more);
    }
}

function localIso(d) {
    return d.toLocaleDateString("en-CA"); // YYYY-MM-DD in local time
}

function parse(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
}

function addDays(iso, n) {
    const d = parse(iso);
    d.setDate(d.getDate() + n);
    return localIso(d);
}

// "Sat 25"
function rowDate(iso) {
    const d = parse(iso);
    return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${d.getDate()}`;
}

// "October 2026"
function monthLabel(iso) {
    return parse(iso).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

