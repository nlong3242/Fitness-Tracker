import { isoOf } from "../utils/dates.js";

/* The calendar's month grid and how a day's plans are shown, apart from
   the page itself (calendar.js). */

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/* Display-only rule: a PLANNED schedule whose date is in the past is
   shown as SKIPPED (user didn't do it on time). The DB row keeps its
   PLANNED status — this is purely how we render. Once stats or
   reporting need a canonical value the backend can promote this. */
export function effectiveStatus(schedule, todayIso) {
    if (schedule.status === "PLANNED" && schedule.date < todayIso) {
        return "SKIPPED";
    }
    return schedule.status;
}

/* 6-row x 7-col grid (42 cells), Monday-start. Always 42 cells so grid
   height is stable when navigating months. */
export function buildMonthGrid(year, month) {
    const first = new Date(year, month, 1);
    const mondayOffset = (first.getDay() + 6) % 7;
    const start = new Date(year, month, 1 - mondayOffset);

    const days = [];
    for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        days.push({
            date: d,
            iso: isoOf(d),
            inMonth: d.getMonth() === month
        });
    }
    return days;
}
