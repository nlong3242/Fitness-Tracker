/* Steps from Apple Health, in the iPhone app only: the Capacitor shell
   (mobile/) carries the @capgo/capacitor-health plugin, asked for steps
   and nothing else, read only. The page has no @capacitor/core (no build
   step), so the plugin is called through the native bridge's
   Capacitor.nativePromise("Health", method, options).

   In a browser healthAvailable() is false and nothing here is called.

   iOS never says whether reading was refused: a refusal looks the same as
   a phone with no steps, every day 0. So "asked" only records that the
   permission screen was shown (it only ever shows once; asking again just
   answers straight away). */

const PLUGIN = "Health";
const ASKED_KEY = "fitness.healthStepsAsked";

export function healthAvailable() {
    const cap = window.Capacitor;
    return !!cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()
        && typeof cap.nativePromise === "function";
}

function call(method, options) {
    return window.Capacitor.nativePromise(PLUGIN, method, options || {});
}

export function stepsAsked() {
    try {
        return localStorage.getItem(ASKED_KEY) === "1";
    } catch (e) {
        return false;
    }
}

// Apple's permission screen for steps (read only). Resolves once it's
// answered, whatever the answer.
export async function askForSteps() {
    await call("requestAuthorization", { read: ["steps"] });
    try { localStorage.setItem(ASKED_KEY, "1"); } catch (e) { /* asked again next time */ }
}

function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// Local midnight of a "YYYY-MM-DD".
function dayStart(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
}

/* The step totals of whole local days from fromIso to toIso ("YYYY-MM-DD",
   both included), oldest first: 0 for a day with none. HealthKit's own
   daily sums, so an iPhone and a Watch counting the same walk count it
   once, as in the Health app. One call however long the range (steps.js
   keeps it to a year); a range running into today ends now. */
export async function dailyStepTotals(fromIso, toIso) {
    const first = dayStart(fromIso);
    const last = dayStart(toIso);
    // Rounded: a range across a clock change is an hour short or over.
    const days = Math.round((last - first) / 86400000) + 1;
    if (!(days > 0)) return [];
    const now = new Date();
    const after = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
    const end = after < now ? after : now;
    const totals = new Array(days).fill(0);
    if (end <= first) return totals;   // all still to come
    const { samples } = await call("queryAggregated", {
        dataType: "steps",
        startDate: first.toISOString(),
        endDate: end.toISOString(),
        bucket: "day",
        aggregation: "sum"
    });
    for (const s of samples || []) {
        const day = startOfDay(new Date(s.startDate));
        // Rounded: a day across a clock change is 23 or 25 hours long.
        const i = Math.round((day - first) / 86400000);
        if (i >= 0 && i < days) totals[i] = Math.round(s.value || 0);
    }
    return totals;
}

/* The step totals of the last `days` days, today last (as
   dailyStepTotals, from midnight days - 1 ago until now). */
export async function recentDailySteps(days) {
    const now = new Date();
    const first = startOfDay(now);
    first.setDate(first.getDate() - (days - 1));
    return dailyStepTotals(first.toLocaleDateString("en-CA"), now.toLocaleDateString("en-CA"));
}
