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

// "Done today", "Done yesterday", "Last Mon 24 Nov", or "Never done".
export function lastDoneText(iso) {
    if (!iso) return "Never done";
    const [y, m, d] = iso.split("-").map(Number);
    const day = new Date(y, m - 1, d);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const daysAgo = Math.round((today - day) / 86400000);
    if (daysAgo === 0) return "Done today";
    if (daysAgo === 1) return "Done yesterday";
    return `Last ${day.toLocaleDateString("en-GB", { weekday: "short" })} ${formatShortDate(iso)}`;
}
