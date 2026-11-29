/* Settings (views/settings.js): no tab bar (‹ Home is the way out); ‹ Home,
   the title and who's logged in stay put (a .pinned-head with its line),
   and from You down scrolls under them. Home and the title close together. */
const { run } = require("./harness.cjs");

run({ prefix: "setpin", workoutName: "Pin Set", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    // A small phone, so the rows are longer than the screen.
    await page.setViewport({ width: 375, height: 667, deviceScaleFactor: 1 });
    await page.click("#home-settings-btn");
    await page.waitForSelector("#settings-profile-btn");
    await page.waitForFunction(() => document.getElementById("settings-email").textContent !== "…");
    await t.settle();

    const where = () => page.evaluate(() => {
        const box = sel => document.querySelector(sel).getBoundingClientRect();
        const head = document.querySelector(".pinned-head");
        const me = box(".settings-me");
        const hit = document.elementFromPoint(me.left + me.width / 2, me.top + me.height / 2);
        const s = document.getElementById("app-scroll");
        const nav = document.getElementById("bottom-nav");
        return {
            inHead: ["#settings-back-btn", ".page-title", ".settings-me"].every(sel => head.contains(document.querySelector(sel))),
            youInHead: head.contains(document.querySelector(".section-label")),
            back: Math.round(box("#settings-back-btn").top), title: Math.round(box(".page-title").top), me: Math.round(me.top),
            gap: Math.round(box(".page-title").top - box("#settings-back-btn").bottom),
            meOnTop: !!hit && !!hit.closest(".settings-me"),
            navShown: !!nav && getComputedStyle(nav).display !== "none" && nav.getBoundingClientRect().height > 0,
            scroll: s.scrollTop, room: s.scrollHeight - s.clientHeight,
            edge: getComputedStyle(head).borderBottomColor, edgeW: getComputedStyle(head).borderBottomWidth,
            shadow: getComputedStyle(head).boxShadow,
            youTop: Math.round(box(".section-label").top), headBottom: Math.round(head.getBoundingClientRect().bottom)
        };
    });

    const before = await where();
    check("no tab bar on Settings", !before.navShown);
    check("Home, the title and who's logged in are in the pinned top; You isn't", before.inHead && !before.youInHead);
    check("Home and Settings close together", before.gap <= 12, String(before.gap));
    check("long enough to scroll", before.room > 50, String(before.room));
    check("at the top: the line, no shadow", before.edge === "rgb(59, 39, 35)" && before.edgeW === "2px" && before.shadow === "none",
        `${before.edge} ${before.edgeW} / ${before.shadow}`);
    await t.shot("settings-pinned-top");

    await page.evaluate(() => { const s = document.getElementById("app-scroll"); s.scrollTop = s.scrollHeight; });
    await t.settle();
    const after = await where();
    check("scrolled", after.scroll > 50, String(after.scroll));
    check("Home, the title and the name stay put", after.back === before.back && after.title === before.title && after.me === before.me,
        JSON.stringify([before.back, before.title, before.me, after.back, after.title, after.me]));
    check("…nothing over the name", after.meOnTop);
    check("scrolled: the line and its shadow", after.edge === "rgb(59, 39, 35)" && after.shadow !== "none", after.shadow);
    check("You went under the top", after.youTop < after.headBottom, `${after.youTop} < ${after.headBottom}`);
    await t.shot("settings-pinned-scrolled");

    // Rows still work from down there, and ‹ Home leaves (tab bar back).
    await page.click("#settings-back-btn");
    await page.waitForSelector("#home-day-card");
    await t.settle();
    check("‹ Home: Home, with the tab bar", await page.evaluate(() => getComputedStyle(document.getElementById("bottom-nav")).display !== "none"));
});
