/* The tab bar shows only on the four tabs (Home, Workouts, Calendar,
   Exercises) and a popup over one; every page opened from them hides it
   (a .task-flow top row, bottom-nav.css). Opens every route after a
   reload, and the pages without a route by tapping. */
const { run } = require("./harness.cjs");

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

run({ prefix: "tabbar", workoutName: "Audit Day", exercises: 2 }, "#/home", async t => {
    const { page, workout } = t;
    const ex = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const s = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
    await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex[0].id}`, ex[0].logType === "REPS" ? { reps: 8 } : { weight: 40, reps: 8 });
    await t.api("POST", `/sessions/${s.id}/finish`);
    await t.api("PUT", `/bodyweight/${iso(new Date())}`, { weightKg: 72 });
    const today = iso(new Date());
    const month = today.slice(0, 7);
    const e = ex[0].id;

    const navShown = () => page.evaluate(() => {
        const n = document.getElementById("bottom-nav");
        return !!n && n.getClientRects().length > 0 && getComputedStyle(n).visibility !== "hidden"
            && getComputedStyle(n).opacity !== "0" && !document.body.classList.contains("nav-hidden")
            && n.getBoundingClientRect().top < innerHeight;
    });
    const results = [];
    const record = async label => {
        await t.settle();
        await new Promise(r => setTimeout(r, 400));
        results.push(`${(await navShown()) ? "BAR   " : "hidden"}  ${label}  (${await page.evaluate(() => location.hash)})`);
    };
    const open = async hash => {
        await page.evaluate(h => { location.hash = h; }, hash);
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await record(hash);
    };

    for (const h of [
        "#/home", "#/workouts", `#/calendar/${month}`, "#/exercises",
        "#/bodyweight", "#/steps", "#/steps/trends",
        "#/settings", "#/settings/password", "#/settings/profile", "#/settings/rest",
        "#/settings/delete-account", "#/settings/focus", "#/settings/permissions", "#/settings/privacy",
        `#/workouts/${workout.id}`, `#/workouts/${workout.id}/sessions`,
        `#/workouts/${workout.id}/sessions/${s.id}?date=${today}`,
        `#/workouts/${workout.id}/sessions/${s.id}/edit?date=${today}&exercise=${e}`,
        `#/workouts/${workout.id}/exercises/${e}`, `#/workouts/${workout.id}/exercises/${e}/history`,
        `#/calendar/${today}`, `#/calendar/${today}/sessions/${s.id}?workout=${workout.id}`,
        `#/exercises/${e}`, `#/exercises/${e}/history`, `#/exercises/${e}/edit`
    ]) {
        try { await open(h); } catch (err) { results.push(`ERROR  ${h}: ${err.message.slice(0, 80)}`); }
    }

    // Pages with no route, reached by tapping.
    const tapThen = async (label, steps) => {
        try {
            await open("#/home");
            results.pop();
            await steps();
            await record(label);
        } catch (err) { results.push(`ERROR  ${label}: ${err.message.slice(0, 100)}`); }
    };
    await tapThen("Create Workout (Workouts +)", async () => {
        await page.click('#bottom-nav [data-tab="workouts"]');
        await page.waitForSelector(".workout-row");
        await t.settle();
        const plus = await page.$("#workouts-add-btn, #new-workout-btn, .page-title-row .icon-btn, [aria-label*='New workout' i], [aria-label*='Create' i]");
        await plus.click();
        await new Promise(r => setTimeout(r, 600));
    });
    await tapThen("Add picker (workout page)", async () => {
        await open(`#/workouts/${workout.id}`); results.pop();
        await page.click("#workout-add-exercise-btn");
        await page.waitForSelector("#picker-list");
    });
    await tapThen("Create exercise (Exercises +)", async () => {
        await page.click('#bottom-nav [data-tab="exercises"]');
        await page.waitForSelector("#library-filter-btn");
        await t.settle();
        const plus = await page.$("#library-create-btn");
        await plus.click();
        await new Promise(r => setTimeout(r, 600));
    });
    await tapThen("Calendar: Plan a workout", async () => {
        await page.click('#bottom-nav [data-tab="calendar"]');
        await page.waitForSelector("#cal-agenda");
        await t.settle();
        const b = await page.evaluateHandle(() => [...document.querySelectorAll("button")].find(x => /Plan a workout/.test(x.textContent)));
        await b.click();
        await new Promise(r => setTimeout(r, 600));
    });
    await tapThen("Live workout (Start)", async () => {
        await t.startWorkout();
    });

    console.log("\n" + results.join("\n") + "\n");
    t.check("audit ran", true);
});
