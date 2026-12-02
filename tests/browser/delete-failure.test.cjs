/* A delete the server turns down says so (api.js assertGone): Delete
   workout with the server failing shows "Couldn't delete it" and the
   workout stays; one already gone (404) counts as deleted. A link that
   fails when adding exercises (assertOk) says how many didn't go in. The
   failures are made in the page, by answering the app's fetch. */
const { run } = require("./harness.cjs");

run({ prefix: "delfail", workoutName: "Delete Fail Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;

    // The app's calls matching `pattern` (method and URL) get `status`.
    const failNext = (method, pattern, status) => page.evaluate((method, pattern, status) => {
        const real = window.fetch;
        window.fetch = (url, opts) => {
            if ((opts && opts.method || "GET") === method && new RegExp(pattern).test(String(url))) {
                window.fetch = real;
                return Promise.resolve(new Response("{}", { status, headers: { "Content-Type": "application/json" } }));
            }
            return real(url, opts);
        };
    }, method, pattern, status);

    const openPage = async () => {
        await page.goto(page.url().split("#")[0] + `#/workouts/${workout.id}`, { waitUntil: "domcontentloaded" });
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await page.waitForSelector(".page-top .more-btn");
        await t.settle();
    };
    const deleteFromMenu = async () => {
        await page.click(".page-top .more-btn");
        await page.waitForSelector(".action-menu-item");
        const items = await page.$$eval(".action-menu-item", els => els.map(e => e.textContent));
        await page.click(`.action-menu-item:nth-child(${items.indexOf("Delete workout") + 1})`);
        await page.waitForSelector(".modal-confirm");
        await page.click(".modal-confirm");
    };
    const exists = async () => (await t.api("GET", "/workouts")).some(w => w.id === workout.id);

    // 1. The server fails: a notice, and the workout is still there.
    await openPage();
    await failNext("DELETE", `/workouts/${workout.id}$`, 500);
    await deleteFromMenu();
    await page.waitForFunction(() => {
        const m = document.querySelector(".modal-message");
        return m && m.textContent.includes("Couldn't delete it");
    }, { timeout: 10000 });
    check("a failed delete says so", true);
    await t.shot("delete-failure-01-notice");
    await page.click(".modal-confirm");
    await t.settle();
    check("…and the workout is still there", await exists());

    // 2. Adding exercises with one link failing: a notice with the count.
    await openPage();
    await page.evaluate(() => document.getElementById("workout-add-exercise-btn").click());
    await page.waitForSelector("#picker-list .picker-checkbox");
    await t.settle();
    // The first two rows drawn (the list draws in chunks).
    const spare = await page.$$eval("#picker-list .picker-select-row", rows => rows.slice(0, 2).map(r => Number(r.dataset.id)));
    for (const id of spare) await page.click(`#picker-list .picker-select-row[data-id="${id}"]`);
    await t.settle();
    await failNext("POST", `/exercises/${spare[0]}/link$`, 500);
    await page.evaluate(() => document.getElementById("picker-add-btn").click());
    await page.waitForFunction(() => {
        const m = document.querySelector(".modal-message");
        return m && m.textContent.includes("Couldn't add one exercise");
    }, { timeout: 10000 });
    check("a failed link says how many didn't go in", true);
    await page.click(".modal-confirm");
    await t.settle();
    const now = (await t.api("GET", `/workouts/${workout.id}/exercises`)).map(e => e.id);
    check("…and the other one went in", now.includes(spare[1]) && !now.includes(spare[0]), now.join());

    // 3. Already gone (deleted on another device): counts as deleted.
    await openPage();
    await failNext("DELETE", `/workouts/${workout.id}$`, 404);
    await deleteFromMenu();
    await page.waitForFunction(id => !location.hash.includes(`/workouts/${id}`) || !document.querySelector(".modal-message"),
        { timeout: 10000 }, workout.id);
    await t.settle();
    check("a delete answered 404 shows no error",
        !(await page.$eval(".modal-message", m => m.textContent.includes("Couldn't")).catch(() => false)));
});
