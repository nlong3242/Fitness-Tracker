/* The exercise popup (tapping an exercise's name in a live workout): a
   line under its History / Overview tabs over the part that scrolls, as
   under a page's pinned top, and the hard shadow once something has
   scrolled under it. */
const { run } = require("./harness.cjs");

run({ prefix: "popline", workoutName: "Line Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    await t.startWorkout();
    await page.waitForSelector(".exercise-card-title");
    await t.settle();
    await page.click(".exercise-card-title");
    await page.waitForSelector(".modal-tab-row");
    await page.click('.modal-tab-row [data-tab="overview"]');
    await page.waitForSelector('[data-body="overview"]:not([hidden])');
    await t.settle();

    const look = () => page.$eval('[data-body="overview"]', b => ({
        line: getComputedStyle(b).borderTopColor, width: getComputedStyle(b).borderTopWidth,
        shadow: getComputedStyle(b).boxShadow, room: b.scrollHeight - b.clientHeight, scroll: b.scrollTop
    }));
    const before = await look();
    check("the Overview scrolls", before.room > 20, String(before.room));
    check("a line under the tabs", before.line === "rgb(59, 39, 35)" && before.width === "2px", `${before.line} ${before.width}`);
    check("at the top: no shadow", before.shadow === "none", before.shadow);
    await page.$eval('[data-body="overview"]', b => { b.scrollTop = b.scrollHeight; });
    await t.settle();
    const after = await look();
    check("scrolled: the shadow", after.scroll > 0 && after.shadow !== "none", `${after.scroll} ${after.shadow}`);
    await t.shot("exercise-popup-line");
    await page.$eval('[data-body="overview"]', b => { b.scrollTop = 0; });
    await t.settle();
    check("back at the top: no shadow", (await look()).shadow === "none");

    // History has the line too.
    await page.click('.modal-tab-row [data-tab="history"]');
    await page.waitForSelector('[data-body="history"]:not([hidden])');
    check("History: the line too", await page.$eval('[data-body="history"]', b => getComputedStyle(b).borderTopColor) === "rgb(59, 39, 35)");
    await page.click(".modal-cancel");
});
