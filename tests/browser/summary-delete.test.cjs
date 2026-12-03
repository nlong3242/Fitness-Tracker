/* A finished session's summary has a ⋮ by the name with Add exercise
   (session-menus.test.cjs) and Delete session
   (views/summary.js): it asks first; Cancel keeps it, Delete removes the
   session and goes where Back goes (here, Past sessions). */
const { run } = require("./harness.cjs");

run({ prefix: "sumdel", workoutName: "Sum Del", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const s = await t.finishedSession(workout.id, [[bench, { weight: 80, reps: 5 }]]);

    await t.reloadAt(`#/workouts/${workout.id}/sessions/${s.id}?date=${s.date}`);
    await page.waitForSelector(".summary-exercise-card");
    await t.settle();

    const place = await page.evaluate(() => {
        const h = document.querySelector(".summary-title").getBoundingClientRect();
        const m = document.getElementById("summary-more-btn").getBoundingClientRect();
        return { sameLine: m.top < h.bottom && m.bottom > h.top, right: m.left >= h.right - 1,
            plain: document.getElementById("summary-more-btn").classList.contains("plain") };
    });
    check("a plain ⋮ at the right of the name", place.sameLine && place.right && place.plain, JSON.stringify(place));

    await page.click("#summary-more-btn");
    await page.waitForSelector(".action-menu-item");
    const items = await page.$$eval(".action-menu-item", b => b.map(x => x.textContent));
    check("⋮: Add exercise, Delete session", items.join() === "Add exercise,Delete session", items.join());
    await t.shot("summary-delete-menu");
    await page.click(".action-menu-item.danger");
    await page.waitForSelector(".modal-confirm");
    await t.settle();
    check("asks first", (await page.$eval(".modal-message", e => e.textContent)).startsWith("Delete the session from "));
    await page.click(".modal-cancel");
    await t.settle();
    check("Cancel keeps it", !(await t.sessionGone(workout.id, s.id)) && (await page.$(".summary-exercise-card")) !== null);

    await page.click("#summary-more-btn");
    await page.waitForSelector(".action-menu-item");
    await page.click(".action-menu-item.danger");
    await page.waitForSelector(".modal-confirm");
    await t.settle();
    await page.click(".modal-confirm");
    await page.waitForFunction(() => !document.querySelector(".summary-exercise-card"));
    await t.settle();
    check("Delete removes it", await t.sessionGone(workout.id, s.id));
    check("and goes back to Past sessions", /\/sessions$|\/sessions\?|#\/workouts\/\d+\/sessions/.test(await page.evaluate(() => location.hash)),
        await page.evaluate(() => location.hash));
});
