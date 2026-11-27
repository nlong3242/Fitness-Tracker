/* Page changes move (utils/pageTransition.js): a page opened slides in
   from the right, Back slides in from the left, a tab fades; a page
   redrawing itself, or one drawn without a tap (startup), doesn't move.
   The old page fades out (a copy, on top, ignoring taps). Page parts holding a fixed bar (the picker's Add) only fade, so the bar
   never rides along. Reduce Motion: fades only. Rows sink while pressed. A tab switch gives a haptic tap.

   Runs with motion on (seed.motion); every other test runs as Reduce Motion. */
const { run } = require("./harness.cjs");

run({ prefix: "pagemove", workoutName: "Move Day", exercises: 1, motion: true }, "#/home", async t => {
    const { page, check } = t;

    // Note each animation started on a page part (a child of #app-content).
    await page.evaluateOnNewDocument(() => {
        window.__moves = [];
        window.__ghosts = [];
        window.__buzz = 0;
        navigator.vibrate = function() { window.__buzz++; return true; };
        const real = Element.prototype.animate;
        Element.prototype.animate = function(frames, opts) {
            if (this.classList.contains("page-ghost")) {
                const copy = this.shadowRoot;
                const first = copy && copy.querySelector(".page-ghost-sheet > *");
                const ids = copy ? [...copy.querySelectorAll(".page-ghost-sheet [id]")].map(e => e.id) : [];
                window.__ghosts.push({
                    top: first ? Math.round(first.getBoundingClientRect().top) : null,
                    to: (frames[1] || {}).transform || "",
                    // The copy keeps its ids, out of the app's reach in the shadow root.
                    idsHidden: ids.length > 0 && ids.every(id => { const e = document.getElementById(id); return !e || !!e.closest("#app-content"); }),
                    taps: getComputedStyle(this).pointerEvents !== "none"
                });
            }
            if (this.parentElement && this.parentElement.id === "app-content") {
                const from = frames[0] || {};
                const fixed = [this, ...this.querySelectorAll("*")].some(n => getComputedStyle(n).position === "fixed");
                window.__moves.push({ part: this.className || this.tagName, from: from.transform || "", fixed });
            }
            const run = real.call(this, frames, opts);
            if (window.__freeze) run.pause(); // held at its first frame for a picture
            return run;
        };
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#home-day-card");
    await t.settle();

    const take = () => page.evaluate(() => window.__moves.splice(0));
    const ghosts = () => page.evaluate(() => window.__ghosts.splice(0));
    const gone = () => t.waitFor(() => !document.querySelector(".page-ghost"));
    const summary = moves => moves.map(m => m.from || "fade").join(",");
    const all = (moves, fn) => moves.length > 0 && moves.every(fn);

    check("startup: Home just appears", (await take()).length === 0);

    // A tab: fades. First held at its first frame: the copy must look just like Home.
    await t.shot("page-transition-00-home");
    await page.evaluate(() => { window.__freeze = true; });
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-row");
    await t.shot("page-transition-00-home-copy");
    await page.evaluate(() => { window.__freeze = false; document.getAnimations().forEach(a => a.play()); });
    await page.waitForSelector(".workout-row");
    let moves = await take();
    check("tab: fades, no slide", all(moves, m => m.from === ""), summary(moves));
    let g = await ghosts();
    check("tab: Home fades out over it, without moving", g.length === 1 && g[0].to === "none" || g.length === 1 && g[0].to === "translateX(0px)", JSON.stringify(g));
    check("tab: a light haptic tap", await page.evaluate(() => window.__buzz) === 1);
    check("the old page's copy goes", await gone());
    await page.click('#bottom-nav [data-tab="workouts"]');
    await t.settle();
    check("the tab already open: no haptic, no move", await page.evaluate(() => window.__buzz) === 1 && (await take()).length === 0);

    // Opening a workout: from the right
    await t.settle();
    const listTop = await page.$eval("#app-content > *", e => Math.round(e.getBoundingClientRect().top));
    await t.tap(".workout-row-text");
    await page.waitForSelector("#workout-back-btn");
    moves = await take();
    check("open: slides in from the right", all(moves, m => m.from === "translateX(28px)"), summary(moves));
    g = await ghosts();
    check("open: the list fades out where it was, drifting left", g.length === 1 && g[0].top === listTop && g[0].to === "translateX(-14px)", `${JSON.stringify(g)} list top ${listTop}`);
    check("its copy never takes a tap, and its ids never found by the app", g.length === 1 && !g[0].taps && g[0].idsHidden, JSON.stringify(g));
    check("the copy goes", await gone());
    await t.shot("page-transition-01-workout");

    // The picker: the part holding the fixed Add bar only fades
    await t.settle();
    await page.click("#workout-add-exercise-btn");
    await page.waitForSelector("#picker-search");
    moves = await take();
    const bar = moves.filter(m => m.fixed);
    check("picker: the Add bar's part fades, never slides", bar.length > 0 && bar.every(m => m.from === ""), JSON.stringify(moves));
    check("picker: the rest slides in", moves.some(m => !m.fixed && m.from === "translateX(28px)"), summary(moves));

    // Cancel counts as back
    await t.settle();
    await page.click("#picker-cancel-btn");
    await page.waitForSelector("#workout-back-btn");
    moves = await take();
    check("Cancel: slides in from the left", all(moves, m => m.from === "translateX(-28px)"), summary(moves));

    // Back: from the left
    await t.settle();
    await page.click("#workout-back-btn");
    await page.waitForSelector(".workout-row");
    moves = await take();
    check("Back: slides in from the left", all(moves, m => m.from === "translateX(-28px)"), summary(moves));
    g = await ghosts();
    check("Back: the workout drifts right as it goes", g.length === 3 && g[2].to === "translateX(14px)", JSON.stringify(g));

    // Calendar: next month from the right, previous from the left, Today on this month doesn't move
    await t.settle();
    await page.click('#bottom-nav [data-tab="calendar"]');
    await page.waitForSelector("#cal-next");
    await t.settle();
    await take();
    await page.click("#cal-today");
    await t.settle();
    moves = await take();
    check("Today on this month: same page, doesn't move", moves.length === 0, summary(moves));
    await page.click("#cal-next");
    await t.settle();
    moves = await take();
    check("next month: from the right", all(moves, m => m.from === "translateX(28px)"), summary(moves));
    await page.click("#cal-prev");
    await t.settle();
    moves = await take();
    check("previous month: from the left", all(moves, m => m.from === "translateX(-28px)"), summary(moves));

    // Rows sink while pressed; not when it's their Start button
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-row");
    await t.settle();
    const sinkOf = async selector => {
        const box = await (await page.$(selector)).boundingBox();
        await page.mouse.move(box.x + 10, box.y + box.height / 2);
        await page.mouse.down();
        await t.settle(); // the sink eases over 0.1 s
        const tf = await page.$eval(".workout-row", r => getComputedStyle(r).transform);
        await page.mouse.move(4, 4);
        await page.mouse.up();
        await t.settle();
        return tf;
    };
    const rowPress = await sinkOf(".workout-row-text");
    check("a row sinks 2px while pressed", rowPress === "matrix(1, 0, 0, 1, 0, 2)", rowPress);
    const startPress = await sinkOf(".workout-row-start");
    // (-1px is the desktop hover lift; a phone has none)
    check("pressing the row's Start: the row doesn't sink", startPress !== "matrix(1, 0, 0, 1, 0, 2)", startPress);
    await t.settle();
    check("letting go elsewhere opens nothing", !!(await page.$(".workout-row")));

    // Reduce Motion: fades only
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await gone();
    await take();
    await ghosts();
    await t.tap(".workout-row-text");
    await page.waitForSelector("#workout-back-btn");
    moves = await take();
    check("Reduce Motion: open fades, no slide", all(moves, m => m.from === ""), summary(moves));
    check("Reduce Motion: the old page goes at once", (await ghosts()).length === 0 && !(await page.$(".page-ghost")));
});
