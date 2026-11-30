/* An exercise's page: Back, the name and the Overview / History tabs stay
   put (a .pinned-head) while the tab's contents scroll under them. */
const { run } = require("./harness.cjs");

run({ prefix: "exppin", workoutName: "Pin Day", exercises: 1 }, "#/home", async t => {
    const { page, check, workout } = t;
    // A few finished sessions, so History is long too.
    const [ex] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    for (let d = 0; d < 6; d++) {
        const s = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
        for (let i = 0; i < 4; i++) {
            await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex.id}`, ex.logType === "REPS" ? { reps: 8 + i } : { weight: 40 + i * 5, reps: 8 });
        }
        await t.api("POST", `/sessions/${s.id}/finish`, {});
    }

    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector("#library-search");
    await page.type("#library-search", ex.name);
    await page.waitForFunction(n => [...document.querySelectorAll(".library-row")].some(r => r.textContent.includes(n)), {}, ex.name);
    await t.settle();
    await page.evaluate(n => [...document.querySelectorAll(".library-row")].find(r => r.textContent.includes(n)).click(), ex.name);
    await page.waitForSelector(".exp-tabs");
    await t.settle();

    const where = () => page.evaluate(() => {
        const top = sel => Math.round(document.querySelector(sel).getBoundingClientRect().top);
        const tabs = document.querySelector(".exp-tabs .tab-switch-btn").getBoundingClientRect();
        const hit = document.elementFromPoint(tabs.left + tabs.width / 2, tabs.top + tabs.height / 2);
        const s = document.getElementById("app-scroll");
        return { back: top("#exp-back-btn"), title: top(".exh-page-title"), tabs: Math.round(tabs.top),
            tabsOnTop: !!hit && !!hit.closest(".exp-tabs"), scroll: s.scrollTop, room: s.scrollHeight - s.clientHeight,
            edge: getComputedStyle(document.querySelector(".pinned-head")).borderBottomColor,
            shadow: getComputedStyle(document.querySelector(".pinned-head")).boxShadow,
            panelTop: top("#exp-body"), headBottom: Math.round(document.querySelector(".pinned-head").getBoundingClientRect().bottom) };
    });

    for (const tab of ["overview", "history"]) {
        await page.click(`.exp-tabs [data-tab="${tab}"]`);
        await page.waitForFunction(n => document.querySelector(`.exp-tabs [data-tab="${n}"]`).classList.contains("selected"), {}, tab);
        if (tab === "history") await page.waitForSelector("#exp-body .exh-records, #exp-body .exh-session, #exp-body .exh-empty");
        await t.settle();
        await page.evaluate(() => { document.getElementById("app-scroll").scrollTop = 0; });
        await t.settle();
        const before = await where();
        // Overview is long; the seeded History only a little longer than the screen.
        const enough = tab === "overview" ? 100 : 10;
        check(`${tab}: long enough to scroll`, before.room > enough, String(before.room));
        check(`${tab}: at the top, a line under the pinned part already, no shadow`, before.edge === "rgb(59, 39, 35)" && before.shadow === "none", `${before.edge} / ${before.shadow}`);
        await page.evaluate(() => { const s = document.getElementById("app-scroll"); s.scrollTop = s.scrollHeight; });
        await t.settle();
        const after = await where();
        check(`${tab}: scrolled`, after.scroll > enough, String(after.scroll));
        check(`${tab}: Back stays put`, after.back === before.back, `${before.back} → ${after.back}`);
        check(`${tab}: the name stays put`, after.title === before.title, `${before.title} → ${after.title}`);
        check(`${tab}: the tabs stay put, nothing over them`, after.tabs === before.tabs && after.tabsOnTop, `${before.tabs} → ${after.tabs}`);
        check(`${tab}: scrolled, the line and its shadow`, after.edge === "rgb(59, 39, 35)" && after.shadow !== "none", `${after.edge} / ${after.shadow}`);
        check(`${tab}: the contents went under the top`, after.panelTop < after.headBottom, `${after.panelTop} < ${after.headBottom}`);
        await t.shot(`exercise-pinned-${tab}`);
    }

    // The tabs still switch from down there, and Back still leaves.
    await page.click('.exp-tabs [data-tab="overview"]');
    await page.waitForFunction(() => document.querySelector('.exp-tabs [data-tab="overview"]').classList.contains("selected"));
    check("a tab pressed while scrolled switches", true);
    await page.click("#exp-back-btn");
    await page.waitForSelector("#library-search");
    check("Back still leaves", true);
});
