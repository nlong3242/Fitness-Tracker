/* Create Workout: the name typed into the title, the type chip and the
   library's search and filters stay pinned while the library scrolls
   under them; ticking rows picks exercises (no going to a picker and
   back), each tick box showing its place in the order. Once something is
   ticked a card floats in at the bottom: the picked ones as numbered chips
   and a ⌃ opening a sheet that lists them in order (hold to reorder, ✕ to
   remove, Clear all), over Save Workout, which says how many and asks for
   a name if there's none. Saved in the order shown. */
const { run } = require("./harness.cjs");

run({ prefix: "cworder", workoutName: "Seed Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check } = t;
    await t.api("POST", "/exercises", { name: "Zz Order Press", category: "CHEST", equipment: "Barbell" });
    await t.api("POST", "/exercises", { name: "Mm Order Row", category: "BACK", equipment: "Dumbbell" });
    await t.api("POST", "/exercises", { name: "Aa Order Curl", category: "ARMS" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#workouts-create-btn");

    const dockShown = () => page.$eval("#cw-dock", d => d.classList.contains("shown"));
    const saveText = () => page.$eval("#save-workout-btn", b => b.textContent.trim());
    const chipNames = () => page.$$eval("#cw-chips .cw-chip", c => c.map(e => e.textContent.trim()));
    // A row's tick: { ticked, n } (the number shown in its box).
    const tickOf = n => page.evaluate(n => {
        const row = [...document.querySelectorAll("#cw-library .picker-select-row")].find(r => r.textContent.includes(n));
        return row ? { ticked: row.querySelector(".picker-checkbox").checked, n: row.querySelector(".cw-tick-n").textContent } : null;
    }, n);
    async function search(q) {
        await page.click("#cw-search", { clickCount: 3 });
        if (q) await page.type("#cw-search", q);
        else await page.keyboard.press("Backspace");
    }
    async function tick(name) {
        await search(name);
        await page.waitForFunction(n => [...document.querySelectorAll("#cw-library .picker-select-row")]
            .some(r => r.textContent.includes(n)), {}, name);
        await page.evaluate(n => [...document.querySelectorAll("#cw-library .picker-select-row")]
            .find(r => r.textContent.includes(n)).click(), name);
    }
    // The card slides up: wait until it has stopped, so a press lands on it.
    const dockSettled = () => t.waitFor(() => {
        const d = document.getElementById("cw-dock");
        return d.classList.contains("shown") && getComputedStyle(d).transform === "none";
    });

    await page.click("#workouts-create-btn");
    await page.waitForSelector("#new-workout-name");
    await page.waitForSelector("#cw-library .picker-select-row");
    await t.settle();
    check("nothing ticked: no card", !(await dockShown()));
    check("the library is on the page", await page.$$eval("#cw-library .picker-select-row", r => r.length) > 5);
    await t.shot("create-workout-01-empty");

    // Ticked Z, then A, then M: numbered in that order.
    await tick("Zz Order Press");
    check("one ticked: the card shows, with the count", await dockSettled() && await saveText() === "Save Workout · 1 exercise",
        await saveText());
    check("its box shows 1", JSON.stringify(await tickOf("Zz Order Press")) === JSON.stringify({ ticked: true, n: "1" }));
    await tick("Aa Order Curl");
    await tick("Mm Order Row");
    check("three ticked: the count", await saveText() === "Save Workout · 3 exercises", await saveText());
    check("the third's box shows 3", (await tickOf("Mm Order Row")).n === "3");
    let got = await chipNames();
    check("the chips, numbered in order", JSON.stringify(got) === JSON.stringify(["1Zz Order Press", "2Aa Order Curl", "3Mm Order Row"]), got.join(", "));
    // Unticked: out, and the ones after it move up.
    await tick("Aa Order Curl");
    check("unticked: the count goes down", await saveText() === "Save Workout · 2 exercises", await saveText());
    check("…its box empty", JSON.stringify(await tickOf("Aa Order Curl")) === JSON.stringify({ ticked: false, n: "" }));
    await search("Order");
    await page.waitForFunction(() => document.querySelectorAll("#cw-library .picker-select-row").length === 3);
    check("…and the next one is 2 now", (await tickOf("Mm Order Row")).n === "2");
    await tick("Aa Order Curl");   // last again
    await search("Order");
    await page.waitForFunction(() => document.querySelectorAll("#cw-library .picker-select-row").length === 3);
    await dockSettled();
    await t.shot("create-workout-02-picked");

    // The sheet: in order, numbered.
    await page.click("#cw-up");
    await page.waitForSelector(".sheet-backdrop.open #cw-picked-list li");
    await t.settle();
    const sheetNames = () => page.$$eval("#cw-picked-list .wd-row-name", r => r.map(e => e.textContent));
    got = await sheetNames();
    check("the ⌃ opens the picked ones, in order", JSON.stringify(got) === JSON.stringify(["Zz Order Press", "Mm Order Row", "Aa Order Curl"]), got.join(", "));
    check("…with the count", await page.$eval("#cw-picked-title", e => e.textContent) === "3 picked");
    await t.shot("create-workout-03-sheet");

    // Hold the third and drag it to the top.
    const centre = n => page.$eval(`#cw-picked-list li:nth-child(${n}) .wd-row-name`, e => {
        const r = e.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    const a = await centre(3), b = await centre(1);
    let started = false;
    for (let press = 1; press <= 3 && !started; press++) {
        if (press > 1) await page.mouse.up();
        await t.settle();
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        for (let nudge = 0; nudge < 12 && !started; nudge++) {
            await page.mouse.move(a.x, a.y - (6 + nudge % 2));
            started = await t.waitFor(() => !!document.querySelector("#cw-picked-list li.dragging"), undefined, { timeout: 250 });
        }
    }
    check("holding a row lifts it (the sheet stays put)", started && await page.$eval(".sheet", s => s.style.transform === "" || s.style.transform === "none"));
    for (let i = 1; i <= 8; i++) await page.mouse.move(a.x, a.y + (b.y - 20 - a.y) * i / 8);
    await page.mouse.up();
    await t.settle();
    got = await sheetNames();
    check("dragged to the top", JSON.stringify(got) === JSON.stringify(["Aa Order Curl", "Zz Order Press", "Mm Order Row"]), got.join(", "));
    check("…the chips follow", JSON.stringify(await chipNames()) === JSON.stringify(["1Aa Order Curl", "2Zz Order Press", "3Mm Order Row"]));
    check("…and the boxes", (await tickOf("Aa Order Curl")).n === "1" && (await tickOf("Mm Order Row")).n === "3");

    // ✕ takes one out: unticked in the library too. (Taps on the list are
    // ignored for 400 ms after a drag, so the drop isn't a tap.)
    await new Promise(r => setTimeout(r, 450));
    await page.click("#cw-picked-list li:nth-child(2) .cw-picked-x");
    got = await sheetNames();
    check("✕ removes it", JSON.stringify(got) === JSON.stringify(["Aa Order Curl", "Mm Order Row"]), got.join(", "));
    check("…unticked in the library", JSON.stringify(await tickOf("Zz Order Press")) === JSON.stringify({ ticked: false, n: "" }));
    check("…and the count", await page.$eval("#cw-picked-title", e => e.textContent) === "2 picked" && await saveText() === "Save Workout · 2 exercises");
    await page.click("#cw-picked-done");
    check("Done closes it", await t.waitFor(() => !document.querySelector(".sheet-backdrop")));

    // The chips open it too; Clear all empties it, closes it and the card goes.
    await page.click("#cw-chips");
    await page.waitForSelector(".sheet-backdrop.open #cw-picked-clear");
    await t.settle();
    await page.click("#cw-picked-clear");
    check("Clear all: closed", await t.waitFor(() => !document.querySelector(".sheet-backdrop")));
    check("…nothing ticked, no card", !(await dockShown()) && !(await tickOf("Aa Order Curl")).ticked);

    // Pick again: Z, M.
    await tick("Zz Order Press");
    await tick("Mm Order Row");

    // Save with no name: asks for one, doesn't save.
    await dockSettled();
    await t.settle();
    await page.click("#save-workout-btn");
    check("no name: the note shows", await t.waitFor(() => !document.getElementById("cw-name-note").hidden));
    check("…and the name is focused", await page.evaluate(() => document.activeElement.id === "new-workout-name"));
    await page.type("#new-workout-name", "Order Day");
    check("typing a name: the note goes", await page.$eval("#cw-name-note", n => n.hidden));

    // The top stays put while the library scrolls.
    const tops = () => page.evaluate(() => ["#new-workout-name", "#cw-search", "#cw-filter-btn", "#cw-create-btn"]
        .map(s => Math.round(document.querySelector(s).getBoundingClientRect().top)));
    await search("");
    await page.waitForFunction(() => document.querySelectorAll("#cw-library .picker-select-row").length > 20);
    await t.settle();
    const top0 = await tops();
    await page.evaluate(() => { document.getElementById("app-scroll").scrollTop = 1500; });
    await t.settle();
    check("scrolled: the name, search, filters and + Create Exercise stay put", JSON.stringify(top0) === JSON.stringify(await tops()));

    // Saved in the order shown.
    await dockSettled();
    const created = page.waitForResponse(r => r.request().method() === "POST" && /\/workouts$/.test(r.url()));
    await page.click("#save-workout-btn");
    await created;
    await page.waitForSelector("#exercise-list .exercise-row:not(.row-placeholder)");
    const made = (await t.api("GET", "/workouts")).find(w => w.name === "Order Day");
    const saved = (await t.api("GET", `/workouts/${made.id}/exercises`)).map(e => e.name);
    check("saved in that order", JSON.stringify(saved) === JSON.stringify(["Zz Order Press", "Mm Order Row"]), saved.join(", "));
});
