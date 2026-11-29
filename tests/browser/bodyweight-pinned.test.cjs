/* Bodyweight (views/bodyweight.js): Back and the title with its + stay
   put (a .pinned-head with its line, the shadow once scrolled); the chart
   and the weigh-ins scroll under them. Back and the title close together. */
const { run } = require("./harness.cjs");

run({ prefix: "bwpin", workoutName: "Pin Weigh", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const day = n => new Date(Date.now() - n * 86400000).toLocaleDateString("en-CA");
    for (let n = 2; n <= 60; n += 3) await t.api("PUT", `/bodyweight/${day(n)}`, { weightKg: 70 + (n % 7) * 0.4 });

    await page.evaluate(() => { location.hash = "#/bodyweight"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector(".bw-row");
    await t.settle();

    const where = () => page.evaluate(() => {
        const head = document.querySelector(".pinned-head");
        const box = sel => document.querySelector(sel).getBoundingClientRect();
        const add = box("#bw-add-btn");
        const hit = document.elementFromPoint(add.left + add.width / 2, add.top + add.height / 2);
        const s = document.getElementById("app-scroll");
        return {
            inHead: ["#bw-back-btn", ".bw-head .page-title", "#bw-add-btn"].every(sel => head.contains(document.querySelector(sel))),
            chartInHead: head.contains(document.querySelector(".bw-chart-panel")),
            back: Math.round(box("#bw-back-btn").top), title: Math.round(box(".bw-head .page-title").top), add: Math.round(add.top),
            gap: Math.round(box(".bw-head .page-title").top - box("#bw-back-btn").bottom),
            addOnTop: !!hit && !!hit.closest("#bw-add-btn"),
            scroll: s.scrollTop, room: s.scrollHeight - s.clientHeight,
            edge: getComputedStyle(head).borderBottomColor, edgeW: getComputedStyle(head).borderBottomWidth,
            shadow: getComputedStyle(head).boxShadow,
            chartTop: Math.round(box(".bw-chart-panel").top), headBottom: Math.round(head.getBoundingClientRect().bottom)
        };
    });

    const before = await where();
    check("Back, the title and + are pinned; the chart isn't", before.inHead && !before.chartInHead);
    check("Back and the title close together", before.gap <= 12, String(before.gap));
    check("long enough to scroll", before.room > 100, String(before.room));
    check("at the top: the line, no shadow", before.edge === "rgb(59, 39, 35)" && before.edgeW === "2px" && before.shadow === "none",
        `${before.edge} ${before.edgeW} / ${before.shadow}`);
    await t.shot("bodyweight-pinned-top");

    await page.evaluate(() => { const s = document.getElementById("app-scroll"); s.scrollTop = s.scrollHeight; });
    await t.settle();
    const after = await where();
    check("scrolled", after.scroll > 100, String(after.scroll));
    check("Back, the title and + stay put", after.back === before.back && after.title === before.title && after.add === before.add,
        JSON.stringify([before.back, before.title, after.back, after.title]));
    check("…nothing over the +", after.addOnTop);
    check("scrolled: the line and its shadow", after.edge === "rgb(59, 39, 35)" && after.shadow !== "none", after.shadow);
    check("the chart went under the top", after.chartTop < after.headBottom);
    await t.shot("bodyweight-pinned-scrolled");

    // + still opens the weigh-in from down there.
    await page.click("#bw-add-btn");
    check("+ works scrolled", !!(await page.waitForSelector(".modal-overlay", { timeout: 3000 }).catch(() => null)));
});
