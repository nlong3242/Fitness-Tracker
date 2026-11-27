/* Search and the Type filter on the Workouts tab (views/workouts.js, the
   sheet shared with Exercises in components/filterSheet.js): typing
   narrows the cards by name, the sheet has every type, a pick shows a chip
   and "My workouts 1 of 6", and both are kept when the tab is opened
   again. The eye only shows once there are example workouts. */
const { run } = require("./harness.cjs");

run({ prefix: "wsearch", workoutName: "Push Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    await t.api("PATCH", `/workouts/${t.workout.id}`, { type: "PUSH" });
    for (const [name, type] of [["Pull Day", "PULL"], ["Leg Day", "LEGS"], ["Upper Body", "UPPER"], ["Pull Ups Only", "PULL"], ["Mobility", null]]) {
        const w = await t.api("POST", "/workouts", { name });
        if (type) await t.api("PATCH", `/workouts/${w.id}`, { type });
    }
    await page.evaluate(() => { location.hash = "#/workouts"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForFunction(() => document.querySelectorAll(".workout-card").length === 6);
    await t.settle();
    const view = () => page.evaluate(() => ({
        names: [...document.querySelectorAll(".workout-card .workout-row-name")].map(n => n.textContent),
        label: document.getElementById("workouts-label").textContent.replace(/\s+/g, " ").trim(),
        chips: [...document.querySelectorAll("#workouts-active-filters .filter-chip")].map(c => c.textContent.replace("✕", "").trim()),
        dot: !document.querySelector("#workouts-filter-btn .filter-btn-dot").hidden,
        empty: document.querySelector(".workouts-empty")?.textContent || "",
        placeholder: document.getElementById("workouts-search").placeholder,
        eye: getComputedStyle(document.getElementById("workouts-eye-btn")).display !== "none"
    }));

    let v = await view();
    check("Search 6 workouts, all showing", v.placeholder === "Search 6 workouts" && v.names.length === 6 && v.label === "My workouts 6", JSON.stringify(v));
    check("no eye without example workouts", !v.eye);

    // Search
    await page.type("#workouts-search", "pull");
    v = await view();
    check("typing narrows by name", v.names.join() === "Pull Day,Pull Ups Only" && v.label === "My workouts 2 of 6", JSON.stringify(v));
    await page.$eval("#workouts-search", e => { e.value = ""; e.dispatchEvent(new Event("input")); });

    // The sheet: every type, then a pick
    await page.click("#workouts-filter-btn");
    await page.waitForSelector(".sheet-backdrop.open #workouts-type-row .filter-pill");
    await t.settle();
    const pills = await page.$$eval("#workouts-type-row .filter-pill", ps => ps.map(p => p.textContent));
    check("the sheet has Uncategorised, then every type", pills.length === 16 && pills[0] === "Uncategorised" && pills[1] === "Full body", pills.join(","));
    await page.evaluate(() => [...document.querySelectorAll("#workouts-type-row .filter-pill")].find(p => p.textContent === "Pull").click());
    check("Show 2 workouts", await page.$eval("#workouts-filter-show", b => b.textContent) === "Show 2 workouts");
    await t.shot("workouts-search-sheet");
    await page.click("#workouts-filter-show");
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    v = await view();
    check("filtered by Pull, with a chip and the dot", v.names.join() === "Pull Day,Pull Ups Only" && v.chips.join() === "Pull" && v.dot && v.label === "My workouts 2 of 6", JSON.stringify(v));
    await t.shot("workouts-search-filtered");

    // Nothing matches
    await page.type("#workouts-search", "zzz");
    v = await view();
    check("no match says so", v.names.length === 0 && v.empty === "No workouts match.", JSON.stringify(v));
    await page.$eval("#workouts-search", e => { e.value = "day"; e.dispatchEvent(new Event("input")); });

    // Kept after leaving the tab and coming back
    await page.click('#bottom-nav [data-tab="home"]');
    await page.waitForSelector("#home-greeting");
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-card");
    await t.settle();
    v = await view();
    check("kept: Pull and 'day'", v.names.join() === "Pull Day" && v.chips.join() === "Pull"
        && await page.$eval("#workouts-search", e => e.value) === "day", JSON.stringify(v));

    // The chip clears it
    await page.click("#workouts-active-filters .filter-chip");
    v = await view();
    check("the chip clears the filter", v.chips.length === 0 && !v.dot && v.names.join() === "Push Day,Pull Day,Leg Day", JSON.stringify(v));
    check("fits at 390px", await page.evaluate(() => document.documentElement.scrollWidth <= 390));
});
