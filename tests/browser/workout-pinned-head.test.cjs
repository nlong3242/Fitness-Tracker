/* A workout's page: the top (Back and ⋮, the name, type, stats, Start
   Workout and the Exercises heading) stays put while only the exercise
   list scrolls under it, so Start can be pressed from anywhere. */
const { run } = require("./harness.cjs");

/* No tab bar on it either (a task-flow page): ‹ Workouts is the way out. */
run({ prefix: "wdpin", workoutName: "Long Day", exercises: 12 }, "#/workouts", async t => {
    const { page, check } = t;
    await page.waitForSelector(".workout-row-text");
    await t.settle();
    await t.tap(".workout-row-text");
    await page.waitForSelector("#exercise-list .exercise-row:not(.row-placeholder)");
    await t.settle();

    const where = () => page.evaluate(() => {
        const top = el => Math.round(document.querySelector(el).getBoundingClientRect().top);
        const head = document.querySelector(".pinned-head").getBoundingClientRect();
        const first = document.querySelector("#exercise-list .exercise-row").getBoundingClientRect();
        const start = document.getElementById("workout-start-btn");
        // What's actually on screen at Start's middle: Start, not a row over it.
        const r = start.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
            title: top(".wd-title"), stats: top("#wd-stats"), start: top("#workout-start-btn"),
            headBottom: Math.round(head.bottom), firstTop: Math.round(first.top),
            startOnTop: start.contains(hit),
            scroll: document.getElementById("app-scroll").scrollTop,
            canScroll: document.getElementById("app-scroll").scrollHeight > innerHeight
        };
    });

    const barShown = () => page.evaluate(() => document.getElementById("bottom-nav").getBoundingClientRect().height > 0);
    check("no tab bar on a workout's page", !(await barShown()));
    const before = await where();
    check("12 exercises don't fit: the list scrolls", before.canScroll);
    await t.shot("workout-pinned-01-top");

    await page.evaluate(() => { const s = document.getElementById("app-scroll"); s.scrollTop = s.scrollHeight; });
    await t.settle();
    const after = await where();
    check("scrolled to the end", after.scroll > 200, String(after.scroll));
    check("the name stays put", after.title === before.title, `${before.title} → ${after.title}`);
    check("the stats stay put", after.stats === before.stats, `${before.stats} → ${after.stats}`);
    check("Start stays put", after.start === before.start, `${before.start} → ${after.start}`);
    check("and can still be pressed (nothing over it)", after.startOnTop);
    check("the first rows went under the top", after.firstTop < after.headBottom, `${after.firstTop} < ${after.headBottom}`);
    check("+ Add Exercise reachable at the end", await page.$eval("#workout-add-exercise-btn", b => {
        const r = b.getBoundingClientRect();
        return r.top > 0 && r.bottom <= innerHeight;
    }));
    await t.shot("workout-pinned-02-scrolled");

    // ‹ Workouts: the tab bar is back on the list.
    await page.click("#workout-back-btn");
    await page.waitForSelector(".workout-row-text");
    await t.settle();
    check("back on Workouts: the tab bar again", await barShown());
    await t.tap(".workout-row-text");
    await page.waitForSelector("#exercise-list .exercise-row:not(.row-placeholder)");
    await t.settle();

    // Start goes into the workout.
    await page.click("#workout-start-btn");
    await page.waitForSelector(".exercise-card");
    check("Start works after scrolling", true);
});
