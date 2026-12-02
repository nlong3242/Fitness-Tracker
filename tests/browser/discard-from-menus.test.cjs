/* Discard workout outside the workout (views/activeWorkout.js
   discardOpenWorkout): the ⋮ of the workout in progress on the Workouts
   tab, its overview and today's plan on the calendar has Discard workout
   (red), which asks, then deletes its sets; other workouts' ⋮ don't. */
const { run } = require("./harness.cjs");

run({ prefix: "discmenu", workoutName: "Disc Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const other = await t.api("POST", "/workouts", { name: "Other Disc" });
    await t.api("POST", `/workouts/${other.id}/exercises/${bench.id}/link`);
    const today = new Date().toLocaleDateString("en-CA");
    await t.api("POST", "/scheduled-workouts", { date: today, workoutId: workout.id });
    const base = page.url().split("#")[0];

    // An open session with a set, then the app reloaded on `hash`.
    const inProgress = async hash => {
        const s = await t.api("POST", `/workouts/${workout.id}/sessions`, { startedAt: new Date().toISOString() });
        await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${bench.id}`, { weight: 60, reps: 8 });
        await page.goto(base + hash, { waitUntil: "domcontentloaded" });
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await t.settle();
        return s;
    };
    const gone = async s => t.api("GET", `/sessions/${s.id}`).then(() => false, () => true);
    const menu = () => page.$$eval(".action-menu-item", items => items.map(i => (i.classList.contains("danger") ? "!" : "") + i.textContent));
    const openMenu = async sel => {
        await page.click(sel);
        await page.waitForSelector(".action-menu-item");
        return menu();
    };
    const closeMenu = async () => {
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => !document.querySelector(".action-menu-item"));
    };
    const discard = async (confirm) => {
        await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent === "Discard workout").click());
        await page.waitForSelector(".modal-confirm");
        const msg = await page.$eval(".modal-message", e => e.textContent);
        await page.click(confirm ? ".modal-confirm" : ".modal-cancel");
        await t.settle();
        return msg;
    };
    const card = name => `[aria-label="Start ${name}"], [aria-label="Resume ${name}"]`;
    const cardMore = name => page.evaluateHandle(n => [...document.querySelectorAll(".workout-card")]
        .find(c => c.querySelector(`[aria-label$=" ${n}"]`)).querySelector(".more-btn"), name);

    // 1. Workouts tab
    let s = await inProgress("#/workouts");
    await page.waitForSelector(card(workout.name));
    let items = await (async () => { await (await cardMore(workout.name)).click(); await page.waitForSelector(".action-menu-item"); return menu(); })();
    check("Workouts: the live one's ⋮ has a red Discard workout, before Reset",
        items.includes("!Discard workout") && items.indexOf("!Discard workout") < items.indexOf("!Reset workout"), items.join(" | "));
    await closeMenu();
    await (await cardMore(other.name)).click();
    await page.waitForSelector(".action-menu-item");
    items = await menu();
    check("Workouts: another workout's ⋮ has none", !items.some(i => i.includes("Discard")), items.join(" | "));
    await closeMenu();

    await (await cardMore(workout.name)).click();
    await page.waitForSelector(".action-menu-item");
    const msg = await discard(false);
    check("asks first, saying the sets go", /sets you logged are deleted/.test(msg), msg);
    check("Cancel keeps it", !(await gone(s)) && await page.$eval(`[aria-label="Resume ${workout.name}"]`, () => true).catch(() => false));
    await (await cardMore(workout.name)).click();
    await page.waitForSelector(".action-menu-item");
    await discard(true);
    check("Discard deletes it", await gone(s));
    check("Workouts: back to Start, no live dot on Home",
        await t.waitFor(n => !!document.querySelector(`[aria-label="Start ${n}"]`)
            && !document.querySelector('#bottom-nav [data-tab="home"]').classList.contains("live"), workout.name));

    // 2. The workout's overview
    s = await inProgress(`#/workouts/${workout.id}`);
    await page.waitForSelector("#workout-start-btn.live");
    items = await openMenu(".wd-top .more-btn");
    check("overview: Discard workout in its ⋮", items.includes("!Discard workout"), items.join(" | "));
    await discard(true);
    check("overview: deleted, and the button says Start Workout again",
        await gone(s) && await t.waitFor(() => {
            const b = document.getElementById("workout-start-btn");
            return !!b && b.textContent.trim() === "Start Workout" && !b.classList.contains("live");
        }));

    // 3. Today's plan on the calendar
    s = await inProgress(`#/calendar/${today}`);
    await page.waitForSelector(".schedule-start.live");
    items = await openMenu(".schedule-row .more-btn");
    check("calendar: Discard workout in today's plan's ⋮, above Delete", items.includes("!Discard workout") && items.indexOf("!Discard workout") === items.indexOf("!Delete") - 1, items.join(" | "));
    await discard(true);
    check("calendar: deleted, and the plan says Start again",
        await gone(s) && await t.waitFor(() => {
            const b = document.querySelector('.schedule-row [data-action="start"]');
            return !!b && b.textContent.trim() === "Start" && !b.classList.contains("live");
        }));
    items = await openMenu(".schedule-row .more-btn");
    check("calendar: no Discard once nothing's in progress", !items.some(i => i.includes("Discard")), items.join(" | "));
    await closeMenu();
});
