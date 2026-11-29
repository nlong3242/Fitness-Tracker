/* The Workouts tab (views/workouts.js): the title with its +, the search,
   the filter and the eye stay put (a .pinned-head with its line, the
   shadow once scrolled), as on the Exercises tab; "My workouts" and the
   cards scroll under them. */
const { run } = require("./harness.cjs");

run({ prefix: "wtpin", workoutName: "Pin Day 1", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    for (let i = 2; i <= 9; i++) await t.api("POST", "/workouts", { name: `Pin Day ${i}` });
    await page.evaluate(() => { location.hash = "#/workouts"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForFunction(() => document.querySelectorAll(".workout-card").length >= 9);
    await t.settle();

    const where = () => page.evaluate(() => {
        const head = document.querySelector(".pinned-head");
        const top = sel => Math.round(document.querySelector(sel).getBoundingClientRect().top);
        const search = document.getElementById("workouts-search").getBoundingClientRect();
        const hit = document.elementFromPoint(search.left + search.width / 2, search.top + search.height / 2);
        const s = document.getElementById("app-scroll");
        return {
            inHead: ["#workouts-create-btn", "#workouts-search", "#workouts-filter-btn"].every(sel => head.contains(document.querySelector(sel))),
            labelInHead: head.contains(document.getElementById("workouts-label")),
            title: top(".tab-title"), plus: top("#workouts-create-btn"), search: Math.round(search.top), filter: top("#workouts-filter-btn"),
            searchOnTop: !!hit && !!hit.closest(".search-box"),
            scroll: s.scrollTop, room: s.scrollHeight - s.clientHeight,
            edge: getComputedStyle(head).borderBottomColor, edgeW: getComputedStyle(head).borderBottomWidth,
            shadow: getComputedStyle(head).boxShadow,
            labelTop: top("#workouts-label"), headBottom: Math.round(head.getBoundingClientRect().bottom)
        };
    });

    const before = await where();
    check("the title, +, search and filter are in the pinned top; My workouts isn't", before.inHead && !before.labelInHead);
    check("long enough to scroll", before.room > 100, String(before.room));
    check("at the top: the line, no shadow", before.edge === "rgb(59, 39, 35)" && before.edgeW === "2px" && before.shadow === "none",
        `${before.edge} ${before.edgeW} / ${before.shadow}`);
    check("My workouts just under the line", before.labelTop >= before.headBottom && before.labelTop - before.headBottom <= 16,
        `${before.headBottom} → ${before.labelTop}`);
    await t.shot("workouts-tab-pinned-top");

    await page.evaluate(() => { const s = document.getElementById("app-scroll"); s.scrollTop = s.scrollHeight; });
    await t.settle();
    const after = await where();
    check("scrolled", after.scroll > 100, String(after.scroll));
    check("the title, +, search and filter stay put",
        after.title === before.title && after.plus === before.plus && after.search === before.search && after.filter === before.filter,
        JSON.stringify([before.title, before.search, after.title, after.search]));
    check("…nothing over the search", after.searchOnTop);
    check("scrolled: the line and its shadow", after.edge === "rgb(59, 39, 35)" && after.shadow !== "none", after.shadow);
    check("the cards went under the top", after.labelTop < after.headBottom);
    await t.shot("workouts-tab-pinned-scrolled");

    // Typing from down there still searches.
    await page.type("#workouts-search", "Pin Day 9");
    check("search still works scrolled", await t.waitFor(() => document.querySelectorAll(".workout-card").length === 1));
});
