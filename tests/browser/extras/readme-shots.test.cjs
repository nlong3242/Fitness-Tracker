/* Not a test (npm test only runs *.test.cjs in tests/browser itself).
   To retake the README's screenshots after a look change:
       cp extras/readme-shots.test.cjs zz-readme.test.cjs && npm test -- zz-readme; rm zz-readme.test.cjs
   then look at each docs/screenshots/*.png.

   390 × 844 PNGs, in the iPhone app (steps from the stand-in Health):
   home (today's Push Day done), summary (it against yesterday's, green and
   red) and set-logging (Push Day again: two sets logged from last time's
   numbers, the third heavier, the rest timer running). */
const path = require("path");
const { run } = require("../harness.cjs");
const { installHealthStub } = require("../healthStub.cjs");

const OUT = path.join(__dirname, "../../../docs/screenshots");
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayOff = n => iso(new Date(Date.now() + n * 86400000));

run({ prefix: "readme", workoutName: "Push Day", exercises: 3 }, "#/home", async t => {
    const { page, workout } = t;
    const STILL = "* { transition: none !important; animation: none !important; caret-color: transparent !important; }";
    const snap = async name => {
        await page.addStyleTag({ content: STILL });
        await t.settle();
        await page.screenshot({ path: path.join(OUT, name + ".png"), clip: { x: 0, y: 0, width: 390, height: 844 } });
    };

    const ex = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const now = Date.now();
    // A finished Push Day: sets per exercise as [weight, reps, rir].
    async function session(date, startedAt, minutes, sets) {
        const s = await t.api("POST", `/workouts/${workout.id}/sessions`, { date, startedAt: new Date(startedAt).toISOString() });
        for (let i = 0; i < ex.length; i++) {
            for (const [weight, reps, rir] of sets[i]) {
                await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex[i].id}`, { weight, reps, rir });
            }
        }
        await t.api("POST", `/sessions/${s.id}/finish`, { syncCalendar: true, finishedAt: new Date(startedAt + minutes * 60000).toISOString() });
    }
    await session(dayOff(-1), now - 86400000 - 50 * 60000, 46, [
        [[80, 5, 2], [80, 5, 1], [80, 4, 0]],
        [[26, 10, 2], [26, 9, 1]],
        [[10, 12, 2], [10, 12, 1]]
    ]);
    await session(dayOff(0), now - 50 * 60000, 48, [
        [[82.5, 5, 2], [82.5, 5, 1], [82.5, 3, 0]],
        [[28, 10, 2], [28, 9, 1]],
        [[10, 14, 2], [10, 13, 1]]
    ]);
    await t.api("PUT", `/bodyweight/${dayOff(-2)}`, { weightKg: 72.8 });
    await t.api("PUT", `/bodyweight/${dayOff(0)}`, { weightKg: 72.4 });

    const steps = { [dayOff(0)]: 6379 };
    [10400, 11200, 12800, 10100, 9200, 13300].forEach((n, i) => { steps[dayOff(-(i + 1))] = n; });
    await installHealthStub(page, { steps, asked: true });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();

    // home
    await page.waitForSelector(".home-card-btn");
    await t.waitFor(() => /6,379/.test(document.body.textContent));
    await snap("home");

    // summary: View Summary on today's card
    await page.click(".home-card-btn");
    await page.waitForSelector(".summary-set-num");
    await snap("summary");

    // set-logging: Push Day again, last time's numbers as hints
    await page.click(".back-link");
    await page.waitForSelector(".home-card-btn");
    await t.settle();
    await t.startWorkout();
    await page.waitForSelector(".exercise-card.active .set-input-row");
    await t.settle();
    for (const n of [0, 1]) {
        const posted = page.waitForResponse(r => r.request().method() === "POST" && /\/sets\?exerciseId=/.test(r.url()), { timeout: 15000 });
        await page.evaluate(i => document.querySelectorAll(".exercise-card.active .set-input-row .set-input-num")[i].click(), n);
        await posted;
        await t.settle();
    }
    // Set 3 heavier: 85 × 4, saved on leaving the row
    const boxes = await page.$$(".exercise-card.active .set-input-row");
    const inputs = await boxes[2].$$("input");
    await inputs[0].type("85");
    await inputs[1].type("4");
    const posted = page.waitForResponse(r => r.request().method() === "POST" && /\/sets\?exerciseId=/.test(r.url()), { timeout: 15000 });
    await page.evaluate(() => document.activeElement.blur());
    await posted.catch(() => {});
    await t.settle();
    await page.evaluate(() => window.scrollTo(0, 0));
    await snap("set-logging");

    t.check("README screenshots taken", true);
});
