/* Days as the app passes them around: local "YYYY-MM-DD" strings (the
   phone's calendar day, as the server is sent them). Weeks start on
   Monday, as on Home, the calendar and the server. Days are moved by the
   calendar (new Date(y, m, d + n)), so a clock change never shifts one.

   The ISO string is built by hand rather than with
   toLocaleDateString("en-CA"), which depends on the browser's locale data. */

const pad = n => String(n).padStart(2, "0");

// A day in milliseconds, for counting whole days between two midnights.
export const DAY_MS = 24 * 60 * 60 * 1000;

// The local "YYYY-MM-DD" of a Date.
export function isoOf(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayIso() {
    return isoOf(new Date());
}

// Local midnight of a "YYYY-MM-DD".
export function dateOf(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
}

// iso moved by n days (back, if negative).
export function addDays(iso, n) {
    const [y, m, d] = iso.split("-").map(Number);
    return isoOf(new Date(y, m - 1, d + n));
}

// Whole days from one "YYYY-MM-DD" to another (later is positive), whatever
// the clocks did between.
export function daysBetween(fromIso, toIso) {
    const [fy, fm, fd] = fromIso.split("-").map(Number);
    const [ty, tm, td] = toIso.split("-").map(Number);
    return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS);
}

// The Monday of iso's week.
export function mondayIsoOf(iso) {
    return addDays(iso, -((dateOf(iso).getDay() + 6) % 7));
}

export function thisMondayIso() {
    return mondayIsoOf(todayIso());
}
