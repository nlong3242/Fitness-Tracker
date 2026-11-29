/* Create Workout: the name typed into the title, the type chip and the
   library's search and filters stay pinned while the library scrolls
   under them; ticking rows picks exercises (no going to a picker and
   back), and the workout gets them in the order ticked. Save Workout only
   shows once something is ticked, says how many, and asks for a name if
   there's none. */
const { run } = require("./harness.cjs");

run({ prefix: "cworder", workoutName: "Seed Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check } = t;
    await t.api("POST", "/exercises", { name: "Zz Order Press", category: "CHEST", equipment: "Barbell" });
    await t.api("POST", "/exercises", { name: "Mm Order Row", category: "BACK", equipment: "Dumbbell" });
    await t.api("POST", "/exercises", { name: "Aa Order Curl", category: "ARMS" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#workouts-create-btn");

    const saveShown = () => page.$eval(".cw-save-footer", f => f.classList.contains("shown"));
    const saveText = () => page.$eval("#save-workout-btn", b => b.textContent.trim());
    const ticked = n => page.evaluate(n => {
        const row = [...document.querySelectorAll("#cw-library .picker-select-row")].find(r => r.textContent.includes(n));
        return row ? row.querySelector(".picker-checkbox").checked : null;
    }, n);
    async function tick(name) {
        await page.click("#cw-search", { clickCount: 3 });
        await page.type("#cw-search", name);
        await page.waitForFunction(n => [...document.querySelectorAll("#cw-library .picker-select-row")]
            .some(r => r.textContent.includes(n)), {}, name);
        await page.evaluate(n => [...document.querySelectorAll("#cw-library .picker-select-row")]
            .find(r => r.textContent.includes(n)).click(), name);
    }

    await page.click("#workouts-create-btn");
    await page.waitForSelector("#new-workout-name");
    await page.waitForSelector("#cw-library .picker-select-row");
    await t.settle();
    check("no picked list, the library straight under the top", !(await page.$("#pending-exercises-list")));
    check("nothing ticked: no Save", !(await saveShown()));
    check("the library is on the page", await page.$$eval("#cw-library .picker-select-row", r => r.length) > 5);
    await t.shot("create-workout-01-empty");

    // Ticked Z, then A, then M.
    await tick("Zz Order Press");
    check("one ticked: Save shows, with the count", await t.waitFor(() =>
        document.querySelector(".cw-save-footer").classList.contains("shown")) && await saveText() === "Save Workout · 1 exercise",
        await saveText());
    await tick("Aa Order Curl");
    await tick("Mm Order Row");
    check("three ticked: the count", await saveText() === "Save Workout · 3 exercises", await saveText());
    check("its row stays ticked", await ticked("Mm Order Row") === true);
    // Unticked, then ticked again: it goes last.
    await tick("Aa Order Curl");
    check("unticked: the count goes down", await saveText() === "Save Workout · 2 exercises", await saveText());
    await tick("Aa Order Curl");

    // Save with no name: asks for one, doesn't save. (The bar slides up:
    // pressed once it has stopped, or the press lands on a row under it.)
    await t.waitFor(() => getComputedStyle(document.querySelector(".cw-save-footer .picker-action-bar")).transform === "none");
    await t.settle();
    await page.click("#save-workout-btn");
    check("no name: the note shows", await t.waitFor(() => !document.getElementById("cw-name-note").hidden));
    check("…and the name is focused", await page.evaluate(() => document.activeElement.id === "new-workout-name"));
    await t.shot("create-workout-03-no-name");
    await page.type("#new-workout-name", "Order Day");
    check("typing a name: the note goes", await page.$eval("#cw-name-note", n => n.hidden));

    // The top (name, type, search, filters, + Create Exercise) stays put.
    const tops = () => page.evaluate(() => ["#new-workout-name", "#cw-search", "#cw-filter-btn", "#cw-create-btn"]
        .map(s => Math.round(document.querySelector(s).getBoundingClientRect().top)));
    await page.click("#cw-search", { clickCount: 3 });
    await page.keyboard.press("Backspace");
    await page.waitForFunction(() => document.querySelectorAll("#cw-library .picker-select-row").length > 20);
    await t.settle();
    const top0 = await tops();
    await page.evaluate(() => { document.getElementById("app-scroll").scrollTop = 1500; });
    await t.settle();
    const top1 = await tops();
    check("scrolled: the name, search, filters and + Create Exercise stay put", JSON.stringify(top0) === JSON.stringify(top1),
        `${top0} → ${top1}`);
    check("…and the search can still be used", await page.evaluate(() => {
        const r = document.getElementById("cw-search").getBoundingClientRect();
        return !!document.elementFromPoint(r.left + 20, r.top + r.height / 2)?.closest(".search-box");
    }));
    await t.shot("create-workout-02-scrolled");

    // Saved in the order ticked.
    const created = page.waitForResponse(r => r.request().method() === "POST" && /\/workouts$/.test(r.url()));
    await page.click("#save-workout-btn");
    await created;
    await page.waitForSelector("#exercise-list .exercise-row:not(.row-placeholder)");
    const made = (await t.api("GET", "/workouts")).find(w => w.name === "Order Day");
    const saved = (await t.api("GET", `/workouts/${made.id}/exercises`)).map(e => e.name);
    check("saved in the order ticked", JSON.stringify(saved) === JSON.stringify(["Zz Order Press", "Mm Order Row", "Aa Order Curl"]),
        saved.join(", "));
});
