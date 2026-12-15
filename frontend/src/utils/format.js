import { todayIso, dateOf, daysBetween } from "./dates.js";

export function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, function(c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
}

export function formatCategoryLabel(c) {
    if (!c) return "";
    return c.charAt(0) + c.slice(1).toLowerCase();
}

// " (+5)" after a number; format shows the size (e.g. formatDuration).
export function deltaSpan(delta, format = String) {
    if (delta === 0) return "";
    const sign = delta > 0 ? "+" : "-";
    const cls = delta > 0 ? "pos" : "neg";
    return ` <span class="delta ${cls}">(${sign}${format(Math.abs(delta))})</span>`;
}

// 90 → "1:30", 3900 → "1:05:00" (a time logged as seconds).
export function formatDuration(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor(seconds / 60) % 60;
    const s = String(seconds % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

// 62.5 → "62.5", 0.30000000000000004 → "0.3": kg and km to 2 decimals.
export function formatDecimal(n) {
    return String(Math.round(n * 100) / 100);
}

/* What a number box keeps of what was typed: digits only, or with decimal
   a comma counting as a dot and only the first dot kept ("72,5" → "72.5"). */
export function numberText(value, decimal) {
    if (!decimal) return value.replace(/\D/g, "");
    const v = value.replace(/,/g, ".").replace(/[^\d.]/g, "");
    const dot = v.indexOf(".");
    return dot < 0 ? v : v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, "");
}

// A file size as iPhone Settings shows it (1000s): "0 MB", "350 MB", "1.2 GB".
export function formatBytes(bytes) {
    const mb = (bytes || 0) / 1e6;
    if (mb < 1000) return `${mb > 0 && mb < 1 ? 1 : Math.round(mb)} MB`;
    const gb = mb / 1000;
    return `${gb < 10 ? gb.toFixed(1) : Math.round(gb)} GB`;
}

// 2730 → "2,730", 62.5 → "62.5": formatDecimal with thousands marked.
export function formatCount(n) {
    return Number(formatDecimal(n)).toLocaleString("en-GB");
}

/* A set as text, by its log type: "80 kg × 4" (0 kg: "10 reps"),
   "15 reps", "1:30", "5.2 km" (no distance: the time), "100 kg × 40 m",
   "20 kg × 0:45" (no weight: the time). Options, as each place shows it:
   - unit(u): a unit after its number; " kg" as plain text by default, the
     History tab's are small (HTML);
   - rir: " · RIR 2" after weight & reps and reps sets, when recorded (in
     unit's style);
   - time: the time after a distance too ("5.2 km · 28:45", "100 kg × 40 m
     · 0:45"), when there is one. */
export function setText(set, logType, { unit = u => ` ${u}`, rir = false, time = false } = {}) {
    const rirPart = rir && set.rir != null ? unit(`· RIR ${set.rir}`) : "";
    const kg = () => `${formatDecimal(set.weight)}${unit("kg")}`;
    switch (logType) {
        case "REPS": return `${set.reps} reps${rirPart}`;
        case "TIME": return formatDuration(set.durationSeconds);
        case "DISTANCE_TIME": return set.distanceKm != null
            ? `${formatDecimal(set.distanceKm)}${unit("km")}` + (time ? ` · ${formatDuration(set.durationSeconds)}` : "")
            : formatDuration(set.durationSeconds);
        case "WEIGHT_TIME": return set.weight > 0
            ? `${kg()} × ${formatDuration(set.durationSeconds)}` : formatDuration(set.durationSeconds);
        case "WEIGHT_DISTANCE": return `${kg()} × ${formatMetres(set.distanceKm)}${unit("m")}`
            + (time && set.durationSeconds != null ? ` · ${formatDuration(set.durationSeconds)}` : "");
        default: return (set.weight > 0 ? `${kg()} × ${set.reps}` : `${set.reps} reps`) + rirPart;
    }
}

// A distance kept in km, in metres: 0.04 → "40", 0.0125 → "12.5"
// (Weight & distance sets).
export function formatMetres(km) {
    return String(Math.round(km * 100000) / 100);
}

// "2026-11-03" → "3 Nov", or "3 Nov 2025" in another year.
/* A tab's short name: the first letter or digit of the name's first two
   words (split at spaces and hyphens). "Barbell Bench Press - Medium
   Grip" → BB, "3/4 Sit-Up" → 3S, "Deadlift" → D. */
export function exerciseInitials(name) {
    return String(name || "").split(/[\s\-–—]+/)
        .map(word => (word.match(/[\p{L}\p{N}]/u) || [""])[0])
        .filter(Boolean)
        .slice(0, 2)
        .join("")
        .toUpperCase();
}

export function formatShortDate(yyyyMmDd) {
    const [y, m, d] = yyyyMmDd.split("-").map(Number);
    const date = new Date(y, m - 1, d);
    return date.toLocaleDateString("en-GB", y === new Date().getFullYear()
        ? { day: "numeric", month: "short" }
        : { day: "numeric", month: "short", year: "numeric" });
}

// "Tue 17 Nov", with the year added when it isn't this year.
export function formatDayDate(yyyyMmDd) {
    const [y, m, d] = yyyyMmDd.split("-").map(Number);
    const opts = { weekday: "short", day: "numeric", month: "short" };
    if (y !== new Date().getFullYear()) opts.year = "numeric";
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", opts).replace(",", "");
}

export function formatSessionDate(yyyyMmDd) {
    const [y, m, d] = yyyyMmDd.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
    });
}

/* When something was last done, as "Today", "Yesterday" or "Mon 24 Nov"
   (with the year when it isn't this one): a workout's page. */
export function lastDoneDay(iso) {
    const daysAgo = daysBetween(iso, todayIso());
    if (daysAgo === 0) return "Today";
    if (daysAgo === 1) return "Yesterday";
    return `${dateOf(iso).toLocaleDateString("en-GB", { weekday: "short" })} ${formatShortDate(iso)}`;
}

// The same as a phrase: "Done today", "Done yesterday", "Last Mon 24 Nov",
// or "Never done" (the Workouts list, the plan sheet).
export function lastDoneText(iso) {
    if (!iso) return "Never done";
    const day = lastDoneDay(iso);
    if (day === "Today" || day === "Yesterday") return `Done ${day.toLowerCase()}`;
    return `Last ${day}`;
}

// "24th Oct", with the year added when it isn't this year ("24th Oct 2025").
export function formatOrdinalDate(yyyyMmDd) {
    const [y, m, d] = yyyyMmDd.split("-").map(Number);
    const teen = d % 100 >= 11 && d % 100 <= 13;
    const suffix = teen ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[d % 10] || "th");
    const month = new Date(y, m - 1, d).toLocaleDateString("en-GB", { month: "short" });
    return `${d}${suffix} ${month}` + (y !== new Date().getFullYear() ? ` ${y}` : "");
}

// "Tuesday 17 November", for screen readers.
export function formatLongDate(yyyyMmDd) {
    const [y, m, d] = yyyyMmDd.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}
