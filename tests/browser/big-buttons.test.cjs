/* The big buttons (styles/components/big-buttons.css): every one carries
   .big-btn and so looks the same wherever it is, rounded with no dark
   outline and no pixel bevel (no inset shadow). Checked on Home, the
   Workouts tab, a workout's page, the Exercises tab's Filters sheet, the
   Add picker with its picked sheet, and a dialog. */
const { run } = require("./harness.cjs");

run({ prefix: "bigbtn", workoutName: "Big Day", exercises: 2 }, "#/home", async t => {
    const { page, check } = t;

    // Every visible .big-btn: its shape; and how many there were.
    const shapes = () => page.evaluate(() => {
        const seen = [...document.querySelectorAll(".big-btn")].filter(b => b.getClientRects().length > 0);
        const wrong = seen.filter(b => {
            const s = getComputedStyle(b);
            return parseFloat(s.borderTopLeftRadius) !== 12 || s.boxShadow.includes("inset")
                || (s.borderTopStyle !== "none" && !b.classList.contains("quiet"));
        }).map(b => (b.id || b.className) + ": " + getComputedStyle(b).borderTopLeftRadius + " " + getComputedStyle(b).boxShadow);
        return { count: seen.length, wrong };
    });
    const soft = async (where, min = 1) => {
        const s = await shapes();
        check(`${where}: its big buttons are soft (${s.count})`, s.count >= min && s.wrong.length === 0, JSON.stringify(s));
    };

    await page.waitForSelector(".home-card-btn");
    await t.settle();
    await soft("Home");

    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-row");
    await t.settle();
    await soft("Workouts tab");

    await t.tap(".workout-row-text");
    await page.waitForSelector("#workout-start-btn");
    await t.settle();
    await soft("a workout's page");

    // The Add picker: tick two, the card, then the picked sheet's Done.
    await page.click("#workout-add-exercise-btn");
    await t.searchPicker("dumbbell");
    const rows = await page.$$("#picker-list .picker-select-row");
    await rows[0].click();
    await rows[1].click();
    await page.waitForSelector("#picker-add-btn:not([disabled])");
    await t.settle();
    await soft("the Add picker's card");
    await page.click("#picker-up");
    await page.waitForSelector(".sheet-backdrop.open #cw-picked-done");
    await t.settle();
    await soft("the picked sheet", 2);
    await t.shot("big-buttons-picked-sheet");
    await page.click("#cw-picked-done");
    await t.waitFor(() => !document.querySelector(".sheet-backdrop.open"));

    // The Exercises tab's Filters sheet: its Show button.
    await t.settle();
    await page.click("#picker-cancel-btn");
    await page.waitForSelector("#workout-back-btn");
    await t.settle();
    await page.click("#workout-back-btn");
    await page.waitForSelector(".workout-row");
    await t.settle();
    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector("#library-filter-btn");
    await page.click("#library-filter-btn");
    await page.waitForSelector(".sheet-backdrop.open #library-filter-show");
    await t.settle();
    await soft("the Filters sheet");
    await t.shot("big-buttons-filter-sheet");
    await page.click("#library-filter-show");
    await t.waitFor(() => !document.querySelector(".sheet-backdrop.open"));

    // A dialog: the first red item on a workout's ⋮ (Reset) asks first.
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-row");
    await t.settle();
    await t.tap(".workout-row-text");
    await page.waitForSelector("#workout-start-btn");
    await t.settle();
    await page.click(".wd-head .more-btn, .more-btn");
    await page.waitForSelector(".action-menu-item.danger");
    await page.click(".action-menu-item.danger");
    await page.waitForSelector(".modal-confirm");
    await t.settle();
    await soft("a dialog", 2);
    await t.shot("big-buttons-dialog");
    await page.click(".modal-cancel");
});
