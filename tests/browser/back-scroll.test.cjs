/* Back, or a tab, returns to where the page was scrolled
   (utils/pageTransition.js); a page opened starts at the top, and so does
   the tab already showing when tapped again. The library keeps its
   category. A page still filling in after Back is scrolled again as it
   grows, unless the user has started scrolling it themselves. */
const { run } = require("./harness.cjs");

run({ prefix: "backscroll", workoutName: "Long Day", exercises: 3 }, "#/exercises", async t => {
    const { page, check, workout } = t;
    const scrollTop = () => page.$eval("#app-scroll", s => Math.round(s.scrollTop));
    const scrollTo = async y => {
        await page.$eval("#app-scroll", (s, y) => s.scrollTo(0, y), y);
        await t.waitFor(y => Math.abs(document.getElementById("app-scroll").scrollTop - y) <= 1, y);
        await t.settle();
    };

    // A long summary to come back to: 3 exercises × 10 sets
    const exs = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const s = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
    for (const ex of exs) {
        for (let i = 0; i < 10; i++) {
            await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex.id}`, ex.logType === "REPS" ? { reps: 10 + i } : { weight: 40 + i, reps: 8 });
        }
    }
    await t.api("POST", `/sessions/${s.id}/finish`, {});

    // 1. Library: half-way down, open one, Back: the same place
    await page.waitForSelector(".library-row");
    await t.settle();
    await scrollTo(3000);
    const row = await page.evaluate(() => {
        const r = [...document.querySelectorAll(".library-row")].find(el => el.getBoundingClientRect().top > 200);
        return { id: r.dataset.id, top: Math.round(r.getBoundingClientRect().top) };
    });
    await t.tap(`.library-row[data-id="${row.id}"]`);
    await page.waitForFunction(id => location.hash === `#/exercises/${id}`, {}, row.id);
    await t.settle();
    check("an opened page starts at the top", await scrollTop() === 0, await scrollTop());
    await page.click(".page-top .back-link");
    await page.waitForSelector(".library-row");
    await t.settle();
    const backAt = await scrollTop();
    const rowTop = await page.$eval(`.library-row[data-id="${row.id}"]`, r => Math.round(r.getBoundingClientRect().top));
    check("Back: the library where it was", backAt === 3000, backAt);
    check("…the row opened in the same place on screen", rowTop === row.top, `${row.top} → ${rowTop}`);
    await t.shot("back-scroll-01-library");

    // 2. Tabs: a tab first seen starts at the top; back to the Exercises
    //    tab, the library where it was; its tab tapped again, the top.
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-row");
    await t.settle();
    check("a tab not seen before starts at the top", await scrollTop() === 0);
    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector(".library-row");
    await t.settle();
    check("back to the Exercises tab: the library where it was left", await scrollTop() === 3000, await scrollTop());
    await page.click('#bottom-nav [data-tab="exercises"]');
    await t.settle();
    check("its tab tapped again: the top", await scrollTop() === 0, await scrollTop());

    // …with the category it was left on, too
    await page.click("#library-filter-btn");
    await page.waitForSelector("#library-pill-row .filter-pill");
    await page.evaluate(() => [...document.querySelectorAll("#library-pill-row .filter-pill")].find(b => b.textContent === "Legs").click());
    await page.waitForFunction(() => { const c = document.querySelector("#library-active-filters .filter-chip"); return c && c.textContent.startsWith("Legs"); });
    await page.click("#library-filter-show");
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    await t.settle();
    await scrollTo(800);
    await page.click('#bottom-nav [data-tab="calendar"]');
    await page.waitForSelector(".calendar-grid");
    await t.settle();
    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector(".library-row");
    await t.settle();
    const pill = await page.$eval("#library-active-filters .filter-chip", b => b.textContent.replace("\u2715", ""));
    check("…Legs still picked, at the same place", pill === "Legs" && await scrollTop() === 800, `${pill} at ${await scrollTop()}`);

    // 3. Summary still loading after Back: scrolled again as its cards come
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-row");
    await t.settle();
    await t.tap(".workout-row-text");
    await page.waitForSelector("#workout-back-btn");
    await t.settle();
    await page.click(".page-top .more-btn");
    await page.waitForSelector(".action-menu-item");
    await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(b => /past/i.test(b.textContent)).click());
    await page.waitForSelector(".session-row");
    await t.settle();
    await t.tap(".session-row");
    await page.waitForSelector(".summary-exercise-card");
    await t.settle();
    const max = await page.$eval("#app-scroll", s => s.scrollHeight - s.clientHeight);
    check("the summary is long enough to scroll", max > 600, max);
    const target = Math.min(900, max);
    await scrollTo(target);
    await t.shot("back-scroll-02-summary-pinned");
    // A card on screen below the pinned top (Back, the name, the boxes).
    const box = await page.evaluate(() => {
        const head = document.querySelector("#app-content .pinned-head");
        const below = head ? head.getBoundingClientRect().bottom + 10 : 80;
        const c = [...document.querySelectorAll(".summary-exercise-card")].find(el => {
            const r = el.getBoundingClientRect(); return r.top > below && r.top < 700;
        });
        return c ? [...document.querySelectorAll(".summary-exercise-card")].indexOf(c) + 1 : 0;
    });
    // Its sets held back on the way back, so the summary is short at first
    let held = [];
    let holding = false;
    t.setOnRequest((req, url) => {
        if (!holding || req.method() !== "GET" || !/\/sessions\/\d+\/sets$/.test(url)) return false;
        held.push(() => req.continue({ url }));
        return true;
    });
    await page.click(`.summary-exercise-card:nth-child(${box}) .summary-exercise-count`);
    await page.waitForSelector(".exercise-card.active");
    await t.settle();
    holding = true;
    await page.click("#edit-session-back-btn");
    await page.waitForSelector("#summary-back-btn");
    await t.waitFor(() => true);
    check("while it loads the page is short (at the top)", await scrollTop() < target, await scrollTop());
    holding = false;
    held.splice(0).forEach(go => go());
    await page.waitForSelector(".summary-exercise-card");
    await t.settle();
    check("Back to a summary that loads: where it was, once it's in", await scrollTop() === target, `${await scrollTop()} vs ${target}`);

    // 4. …unless a finger got there first
    await page.click(`.summary-exercise-card:nth-child(${box}) .summary-exercise-count`);
    await page.waitForSelector(".exercise-card.active");
    await t.settle();
    holding = true;
    await page.click("#edit-session-back-btn");
    await page.waitForSelector("#summary-back-btn");
    await page.mouse.move(200, 400);
    await page.mouse.wheel({ deltaY: 40 });
    holding = false;
    held.splice(0).forEach(go => go());
    await page.waitForSelector(".summary-exercise-card");
    await t.settle();
    const own = await scrollTop();
    check("the user's own scrolling isn't overridden", own < target, own);
});
