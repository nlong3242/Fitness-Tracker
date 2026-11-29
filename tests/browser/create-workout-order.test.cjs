/* Create Workout: exercises come in the order they were ticked in the
   picker (the last picked goes last), also after a second round of adding,
   and are saved in that order; the list looks like a workout's page (one
   card, a number box, name over category and equipment, a plain ⋮). */
const { run } = require("./harness.cjs");

run({ prefix: "cworder", workoutName: "Seed Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check } = t;
    await t.api("POST", "/exercises", { name: "Zz Order Press", category: "CHEST", equipment: "Barbell" });
    await t.api("POST", "/exercises", { name: "Mm Order Row", category: "BACK", equipment: "Dumbbell" });
    await t.api("POST", "/exercises", { name: "Aa Order Curl", category: "ARMS" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#workouts-create-btn");

    const names = () => page.$$eval("#pending-exercises-list .wd-row-name", r => r.map(e => e.textContent));
    async function pick(order) {
        await page.click("#add-exercise-btn");
        await page.waitForSelector("#picker-search");
        for (const name of order) {
            await page.click("#picker-search", { clickCount: 3 });
            await page.type("#picker-search", name);
            await page.waitForFunction(n => [...document.querySelectorAll(".picker-select-row")]
                .some(r => r.textContent.includes(n)), {}, name);
            await page.evaluate(n => [...document.querySelectorAll(".picker-select-row")]
                .find(r => r.textContent.includes(n)).click(), name);
        }
        // The Add bar slides up when something is ticked: press it once it is
        // ready, not at a spot it is still moving through.
        await page.waitForFunction(n => {
            const b = document.getElementById("picker-add-btn");
            return b && !b.disabled && b.textContent.includes(String(n));
        }, {}, order.length);
        await page.evaluate(() => document.getElementById("picker-add-btn").click());
        await page.waitForSelector("#new-workout-name");
    }

    await page.click("#workouts-create-btn");
    await page.waitForSelector("#new-workout-name");
    check("empty: the note, no card", await page.$eval("#pending-exercises-list", l => l.hidden)
        && !(await page.$eval("#pending-exercises-empty", e => e.hidden)));
    await page.type("#new-workout-name", "Order Day");

    // Ticked Z, then A: they come in that order, not A-Z.
    await pick(["Zz Order Press", "Aa Order Curl"]);
    let got = await names();
    check("in the order ticked", JSON.stringify(got) === JSON.stringify(["Zz Order Press", "Aa Order Curl"]), got.join(", "));
    // A second round goes underneath.
    await pick(["Mm Order Row"]);
    got = await names();
    check("added later: at the bottom", JSON.stringify(got) === JSON.stringify(["Zz Order Press", "Aa Order Curl", "Mm Order Row"]), got.join(", "));

    const look = await page.evaluate(() => {
        const list = document.getElementById("pending-exercises-list");
        const row = list.querySelector("li.exercise-row");
        const more = row.querySelector(".more-btn");
        return {
            card: getComputedStyle(list).borderTopStyle,
            nums: [...list.querySelectorAll(".wd-num")].map(n => n.textContent),
            sub: row.querySelector(".wd-sub")?.textContent,
            plain: more.classList.contains("plain"),
            dashed: getComputedStyle(row).borderBottomStyle
        };
    });
    check("one card around the rows", look.card === "solid", look.card);
    check("numbers in boxes", look.nums.join() === "1,2,3", look.nums.join());
    check("category and equipment under the name", look.sub === "Chest · Barbell", look.sub);
    check("a plain ⋮, no box", look.plain);
    check("dashed lines between rows", look.dashed === "dashed", look.dashed);
    await t.shot("create-workout-order");

    // Remove still works from the ⋮.
    await page.click("#pending-exercises-list li:nth-child(2) .more-btn");
    await page.waitForSelector(".action-menu-item.danger");
    await page.click(".action-menu-item.danger");
    got = await names();
    check("removed from the ⋮", JSON.stringify(got) === JSON.stringify(["Zz Order Press", "Mm Order Row"]), got.join(", "));

    // Saved in that order.
    const created = page.waitForResponse(r => r.request().method() === "POST" && /\/workouts$/.test(r.url()));
    await page.click("#save-workout-btn");
    await created;
    await page.waitForSelector("#exercise-list .exercise-row:not(.row-placeholder)");
    const made = (await t.api("GET", "/workouts")).find(w => w.name === "Order Day");
    const saved = (await t.api("GET", `/workouts/${made.id}/exercises`)).map(e => e.name);
    check("saved in that order", JSON.stringify(saved) === JSON.stringify(["Zz Order Press", "Mm Order Row"]), saved.join(", "));
});
