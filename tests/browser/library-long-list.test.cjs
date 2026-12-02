/* The library's long list (components/libraryList.js): the first rows
   draw at once and the rest a chunk per frame after. Every row still
   arrives, Back from an exercise far down the list comes back to it, and
   a search typed while the list is still drawing shows only its matches. */
const { run } = require("./harness.cjs");

run({ prefix: "liblong", workoutName: "Long Lib", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const all = await t.api("GET", "/exercises");

    const openTab = async () => {
        await page.click('#bottom-nav [data-tab="exercises"]');
        await page.waitForSelector(".library-row");
    };
    const rows = () => page.evaluate(() => document.querySelectorAll(".library-row").length);

    /* How many rows there were when the first ones appeared: counted by an
       observer, which runs straight after the drawing code, before the next
       frame's chunk (counting from the test afterwards can come after every
       chunk under load). */
    await page.evaluate(() => {
        window.__firstRows = null;
        const content = document.getElementById("app-content");
        const watch = new MutationObserver(function() {
            const n = content.querySelectorAll(".library-row").length;
            if (n > 0 && window.__firstRows === null) {
                window.__firstRows = n;
                watch.disconnect();
            }
        });
        watch.observe(content, { childList: true, subtree: true });
    });
    await openTab();
    const first = await page.evaluate(() => window.__firstRows);
    check("the first rows draw straight away, not all 800+", first > 0 && first < all.length, `${first} of ${all.length}`);
    check("then every row arrives",
        await t.waitFor(() => document.querySelectorAll(".library-row").length === Number(document.getElementById("library-search")
            .placeholder.match(/\d+/)[0])), `${await rows()} of ${all.length}`);
    const groups = await page.$$eval(".library-group", gs => gs.map(g =>
        g.querySelectorAll(".library-row").length === Number(g.querySelector(".section-count").textContent)));
    check("each group has as many rows as its count", groups.length > 1 && groups.every(Boolean), JSON.stringify(groups));

    // Far down the list (past the first chunks), into an exercise and Back.
    const far = await page.evaluate(() => {
        const list = document.querySelectorAll(".library-row");
        const row = list[Math.floor(list.length * 0.8)];
        const scroller = document.getElementById("app-scroll");
        row.scrollIntoView({ block: "center" });
        return { id: row.dataset.id, scroll: Math.round(scroller.scrollTop) };
    });
    await t.settle();
    await t.tap(`.library-row[data-id="${far.id}"]`);
    await page.waitForSelector(".page-top .back-link");
    await t.settle();
    await t.tap(".page-top .back-link");
    await page.waitForSelector(`.library-row[data-id="${far.id}"]`);
    const back = await t.waitFor(scroll => Math.abs(document.getElementById("app-scroll").scrollTop - scroll) <= 2, far.scroll);
    const at = await page.evaluate(id => {
        const r = document.querySelector(`.library-row[data-id="${id}"]`).getBoundingClientRect();
        return { top: Math.round(r.top), height: window.innerHeight, scroll: Math.round(document.getElementById("app-scroll").scrollTop) };
    }, far.id);
    check("Back from an exercise far down comes back to it", back && at.top > 0 && at.top < at.height,
        JSON.stringify({ far, at }));

    // A search typed while the list is still drawing: only its matches.
    await page.click('#bottom-nav [data-tab="home"]');
    await page.waitForFunction(() => !document.getElementById("library-search"));
    await openTab();
    await page.$eval("#library-search", e => { e.value = "ohp"; e.dispatchEvent(new Event("input")); });
    await t.settle();
    await t.settle();
    const found = await page.$$eval(".library-row .library-name", els => els.map(e => e.textContent));
    check("a search mid-draw shows only its matches, nothing left over from the full list",
        found.length === 1 && found[0] === "Overhead Press", found.slice(0, 5).join(", ") + ` (${found.length})`);
});
