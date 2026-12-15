/* Holding a row to reorder it and taking it to the screen's bottom edge
   scrolls the list down by itself (utils/dragDrop.js), so a row can go
   to a place that was off screen; to the top of the list (under the
   workout page's pinned top) scrolls back up. */
const { run } = require("./harness.cjs");

run({ prefix: "dragscroll", workoutName: "Long Drag", exercises: 12 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    await page.waitForSelector(".workout-row-text");
    await t.settle();
    await t.tap(".workout-row-text");
    await page.waitForSelector("#exercise-list .exercise-row:not(.row-placeholder)");
    await t.settle();
    const before = (await t.api("GET", `/workouts/${workout.id}/exercises`)).map(e => e.name);
    const scrollTop = () => page.$eval("#app-scroll", s => s.scrollTop);
    const rowCenter = n => page.$eval(`#exercise-list li.exercise-row:nth-child(${n}) .wd-row-name`, e => {
        const r = e.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    const height = await page.evaluate(() => innerHeight);
    // Press and nudge 6-7 px until the drag has started (as the other drag
    // tests do), rather than guessing when the app's timer fires.
    async function pressAndStart(p, dy) {
        for (let press = 1; press <= 3; press++) {
            if (press > 1) await page.mouse.up();
            await t.settle();
            await page.mouse.move(p.x, p.y);
            await page.mouse.down();
            for (let nudge = 0; nudge < 12; nudge++) {
                await page.mouse.move(p.x, p.y + (6 + nudge % 2) * dy);
                const ok = await t.waitFor(() => !!document.querySelector("#exercise-list .exercise-row.dragging"),
                    undefined, { timeout: 250 });
                if (ok) return;
            }
        }
        throw new Error("the drag didn't start");
    }

    // Hold the first exercise, then take it to the bottom edge and keep it there.
    const a = await rowCenter(1);
    await pressAndStart(a, 1);
    const start = await scrollTop();
    for (let i = 1; i <= 10; i++) await page.mouse.move(a.x, a.y + (height - 15 - a.y) * i / 10);
    for (let i = 0; i < 40; i++) {
        await page.mouse.move(a.x + (i % 2), height - 15);
        await new Promise(r => setTimeout(r, 40));
    }
    const scrolled = await scrollTop();
    check("held at the bottom edge: the list scrolls down", scrolled > start + 150, `${start} → ${scrolled}`);
    await t.shot("drag-autoscroll-01-bottom");
    await page.mouse.up();
    await t.settle();

    const after = (await t.api("GET", `/workouts/${workout.id}/exercises`)).map(e => e.name);
    const at = after.indexOf(before[0]);
    check("the row went to a place that was off screen", at >= 8, `now #${at + 1}: ${after.join(", ")}`);
    check("the others kept their order", JSON.stringify(after.filter(n => n !== before[0])) === JSON.stringify(before.slice(1)));

    // Back up: hold the last row and take it to just under the pinned top.
    const headBottom = await page.$eval(".pinned-head", h => h.getBoundingClientRect().bottom);
    const b = await rowCenter(12);
    await pressAndStart(b, -1);
    const low = await scrollTop();
    for (let i = 1; i <= 10; i++) await page.mouse.move(b.x, b.y + (headBottom + 10 - b.y) * i / 10);
    for (let i = 0; i < 40; i++) {
        await page.mouse.move(b.x + (i % 2), headBottom + 10);
        await new Promise(r => setTimeout(r, 40));
    }
    const high = await scrollTop();
    check("held under the pinned top: the list scrolls back up", high < low - 150, `${low} → ${high}`);
    await page.mouse.up();
    await t.settle();
    const last = (await t.api("GET", `/workouts/${workout.id}/exercises`)).map(e => e.name);
    check("and the row went near the top", last.indexOf(after[11]) <= 3, `#${last.indexOf(after[11]) + 1}`);

    // A row dropped in the middle doesn't scroll anything.
    await t.settle();
    const still = await scrollTop();
    const m = await rowCenter(5);
    await pressAndStart(m, 1);
    for (let i = 1; i <= 5; i++) await page.mouse.move(m.x, m.y + 12 * i);
    // Nothing should happen: time for an autoscroll that shouldn't start.
    await new Promise(r => setTimeout(r, 400));
    check("in the middle: no scrolling", await scrollTop() === still);
    await page.mouse.up();
});
