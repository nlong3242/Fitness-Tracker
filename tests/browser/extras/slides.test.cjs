/* Not a test (npm test only runs *.test.cjs in tests/browser itself).
   To retake the intro slides' pictures after a look change:
       cp extras/slides.test.cjs zz-slides.test.cjs && npm test -- zz-slides; rm zz-slides.test.cjs
   then look at each frontend/images/onboarding/*.webp.

   Retakes the intro slides' pictures (frontend/images/onboarding,
   390 × 672 webp) in today's look: plan (Calendar), log (a live workout
   with last time's numbers), rest (the rest card running, bottom of the
   screen) and progress (Home). block (Settings › Block apps, on). */
const path = require("path");
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");

const OUT = path.join(__dirname, "../../frontend/images/onboarding");
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayOff = n => iso(new Date(Date.now() + n * 86400000));

run({ prefix: "slides", workoutName: "Push Day", exercises: 3 }, "#/home", async t => {
    const { page, workout } = t;
    const STILL = "* { transition: none !important; animation: none !important; caret-color: transparent !important; }";
    const snap = async (name, fromBottom = false) => {
        await page.addStyleTag({ content: STILL });
        await t.settle();
        await page.screenshot({ path: path.join(OUT, name + ".webp"), type: "webp", quality: 80,
            clip: { x: 0, y: fromBottom ? 844 - 672 : 0, width: 390, height: 672 } });
    };

    // Leg Day: three leg exercises, repeating today's weekday and three days on.
    const all = await t.api("GET", "/exercises");
    const legs = all.filter(e => e.category === "LEGS" && (e.logType || "WEIGHT_REPS") === "WEIGHT_REPS" && !e.unilateral).slice(0, 3);
    const leg = await t.api("POST", "/workouts", { name: "Leg Day" });
    for (const e of legs) await t.api("POST", `/workouts/${leg.id}/exercises/${e.id}/link`);
    const bit = n => 1 << ((new Date(Date.now() + n * 86400000).getDay() + 6) % 7);
    await t.api("PUT", `/workouts/${leg.id}/repeat?today=${dayOff(0)}`, { weekdays: bit(0) | bit(3) });

    // Last week on the calendar: two done, one skipped.
    await t.api("POST", "/scheduled-workouts", { date: dayOff(-7), workoutId: leg.id, status: "COMPLETED" });
    await t.api("POST", "/scheduled-workouts", { date: dayOff(-4), workoutId: workout.id, status: "COMPLETED" });
    await t.api("POST", "/scheduled-workouts", { date: dayOff(-3), workoutId: leg.id, status: "SKIPPED" });

    // Push Day done earlier today: bench 62.5 × 8, 65 × 7, 65 × 6, and two
    // sets each of the others (7 sets).
    const ex = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const s = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
    for (const [w, r] of [[62.5, 8], [65, 7], [65, 6]]) await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex[0].id}`, { weight: w, reps: r });
    for (const e of ex.slice(1)) for (const [w, r] of [[20, 12], [22.5, 10]]) await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${e.id}`, { weight: w, reps: r });
    await t.api("POST", `/sessions/${s.id}/finish`);
    await t.api("PUT", `/bodyweight/${dayOff(0)}`, { weightKg: 73 });

    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    const steps = { [dayOff(0)]: 6379 };
    [8200, 7400, 9100, 11800, 6900, 5400].forEach((n, i) => { steps[dayOff(-(i + 1))] = n; });
    await installHealthStub(page, { steps, asked: true });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();

    // progress: Home
    await page.waitForSelector(".home-card-btn");
    await t.waitFor(() => /6,379/.test(document.body.textContent));
    await t.settle();
    await snap("progress");

    // plan: Calendar on today
    await page.click('#bottom-nav [data-tab="calendar"]');
    await page.waitForSelector("#cal-agenda .schedule-row");
    await t.settle();
    await snap("plan");

    // block: Settings › Block apps on, 1h 30m, 3 apps kept
    await installHealthStub(page, { steps, asked: true, focus: { authorized: true, allowedCount: 3, grant: true } });
    await page.evaluate(() => { location.hash = "#/settings/focus"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#focus-switch");
    await t.waitFor(() => document.getElementById("focus-apps-sub").textContent !== "…");
    if ((await page.$eval("#focus-switch", e => e.getAttribute("aria-checked"))) !== "true") await page.click("#focus-switch");
    await t.waitFor(() => document.getElementById("focus-switch").getAttribute("aria-checked") === "true");
    await page.evaluate(() => [...document.querySelectorAll("#focus-time button")].find(b => b.textContent.trim() === "1h 30m")?.click());
    await t.settle();
    await snap("block");

    // log: Push Day again, last time's numbers waiting in the rows
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await t.startWorkout();
    await page.waitForSelector(".exercise-card.active .set-input-row");
    await t.settle();
    await snap("log");

    // rest: set 1 done the same again (tap its number), the rest card open
    const posted = page.waitForResponse(r => r.request().method() === "POST" && /\/sets\?exerciseId=/.test(r.url()), { timeout: 15000 });
    await page.click(".exercise-card.active .set-input-row .set-input-num");
    await posted;
    await t.settle();
    if (!(await page.$eval("#rest-timer-panel", p => !p.hidden))) await page.click("#rest-timer-btn");
    await page.waitForSelector("#rest-timer-panel:not([hidden]) .rest-ring-big");
    await t.settle();
    await snap("rest", true);

    t.check("slides taken", true);
});
