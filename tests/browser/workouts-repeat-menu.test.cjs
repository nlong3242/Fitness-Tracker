/* The Workouts tab's ⋮ has Edit repeat and Stop repeat for a workout that
   repeats (views/workouts.js, workoutDetail.js repeatMenuItems), as the
   workout's own page does; none for one that doesn't. Stop works from
   there and the items go. */
const { run } = require("./harness.cjs");

run({ prefix: "wrepeat", workoutName: "Lower Day", exercises: 1 }, "#/home", async t => {
    const { page, check, workout } = t;
    const today = new Date().toLocaleDateString("en-CA");
    const other = await t.api("POST", "/workouts", { name: "No Repeat Day" });
    await t.api("PUT", `/workouts/${workout.id}/repeat?today=${today}`, { weekdays: 9 }); // Mon, Thu
    // A type change on the way (the report that led here)
    await t.api("PATCH", `/workouts/${workout.id}`, { type: "LOWER" });

    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-card");
    await t.settle();

    const menuOf = async name => {
        await page.evaluate(n => [...document.querySelectorAll(".workout-card")]
            .find(c => c.querySelector(".workout-row-name").textContent === n).querySelector(".more-btn").click(), name);
        await page.waitForSelector(".action-menu-item");
        const items = await page.$$eval(".action-menu-item", b => b.map(x => x.textContent));
        return items;
    };
    const closeMenu = async () => {
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => !document.querySelector(".action-menu"));
    };

    let items = await menuOf("Lower Day");
    check("a repeating workout: Edit repeat and Stop repeat", items.includes("Edit repeat") && items.includes("Stop repeat"), items.join(", "));
    await t.shot("workouts-repeat-menu");
    await closeMenu();
    items = await menuOf("No Repeat Day");
    check("one that doesn't: neither", !items.includes("Edit repeat") && !items.includes("Stop repeat"), items.join(", "));
    await closeMenu();

    // Stop from the list
    await menuOf("Lower Day");
    await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent === "Stop repeat").click());
    await page.waitForSelector(".modal-confirm");
    await t.settle();
    await page.click(".modal-confirm");
    await page.waitForFunction(async () => true);
    await t.settle();
    const rule = await t.api("GET", `/workouts/${workout.id}/repeat?today=${today}`).catch(() => null);
    check("stopped", rule === null || rule === "" || rule === undefined, JSON.stringify(rule));
    await t.settle();
    items = await menuOf("Lower Day");
    check("then its ⋮ has no repeat items", !items.includes("Stop repeat"), items.join(", "));
    void other;
});
