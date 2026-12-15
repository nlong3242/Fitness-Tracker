/* The live workout's tabs with a finger (utils/dragDrop.js, active-workout
   .css .exercise-pill): a row too long for the screen scrolls sideways on
   a quick swipe that starts on a tab, and a long press then a move still
   drags one instead of scrolling. */
const { run } = require("./harness.cjs");

run({ prefix: "pillscroll", workoutName: "Long Day", exercises: 8 }, "#/home", async t => {
    const { page, check } = t;
    await t.startWorkout();
    await page.waitForSelector("#exercise-pills .exercise-pill");
    await t.settle();
    const cdp = await page.target().createCDPSession();
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    // Gesture pacing: a finger's moves arrive about a frame apart, a long press is held.
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const row = () => page.$eval("#exercise-pills", e => ({
        left: Math.round(e.scrollLeft), wider: e.scrollWidth > e.clientWidth,
        order: [...e.children].map(p => p.querySelector(".exercise-pill-name").textContent)
    }));
    const centre = n => page.$eval(`#exercise-pills .exercise-pill:nth-child(${n})`, el => {
        const b = el.getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    });

    const before = await row();
    check("8 tabs are wider than the screen", before.wider, JSON.stringify(before));

    // A quick swipe left, starting on the 3rd tab
    const c = await centre(3);
    await touch("touchStart", c.x, c.y);
    for (let i = 1; i <= 10; i++) { await touch("touchMove", c.x - i * 20, c.y); await wait(16); }
    await touch("touchEnd");
    await t.waitFor(() => document.getElementById("exercise-pills").scrollLeft > 50).catch(() => {});
    const swiped = await row();
    check("a swipe on a tab scrolls the row sideways", swiped.left > 50, JSON.stringify(swiped));
    check("…without moving any tab", swiped.order.join() === before.order.join(), swiped.order.join());

    // A long press on the 1st tab, then a move right: drags it
    await page.$eval("#exercise-pills", e => { e.scrollLeft = 0; });
    await t.settle();
    const first = await centre(1);
    await touch("touchStart", first.x, first.y);
    await wait(400);
    for (let i = 1; i <= 10; i++) { await touch("touchMove", first.x + i * 16, first.y); await wait(30); }
    const dragging = await page.evaluate(() => !!document.querySelector(".exercise-pill.dragging"));
    await touch("touchEnd");
    await page.waitForFunction(() => !document.querySelector("#exercise-pills .dragging, #exercise-pills .drag-placeholder"));
    await t.settle();
    const dragged = await row();
    check("a long press then a move drags the tab", dragging && dragged.order[0] === before.order[1] && dragged.order.indexOf(before.order[0]) > 0,
        JSON.stringify({ dragging, order: dragged.order }));
    await t.shot("pill-scroll");
});
