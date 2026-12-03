/* The live workout's review before Finish (views/finishReview.js): ‹ the
   last exercise, "Finish <name>?", the totals in one card, a row per
   exercise with its sets and best, one with none faded and left out; a
   row goes back to its exercise, and Back to the last one. */
const { run } = require("./harness.cjs");

// The pinned top: Back, the name and the four boxes in it, and they stay
// put while the rest scrolls (a spacer makes it long enough to).
const pinnedTop = (page, back) => page.evaluate(async back => {
    const head = document.querySelector("#app-content .pinned-head");
    if (!head) return { head: false };
    const stats = head.querySelector(".summary-stats");
    const inside = {
        sticky: getComputedStyle(head).position === "sticky",
        back: !!head.querySelector(back),
        title: !!head.querySelector(".page-title"),
        boxes: stats ? stats.querySelectorAll(".stat-box").length : 0
    };
    const spacer = document.createElement("div");
    spacer.className = "test-spacer";
    spacer.textContent = " ";
    spacer.setAttribute("aria-hidden", "true");
    document.getElementById("app-content").appendChild(spacer);
    spacer.style.height = "2000px";
    const scroller = document.getElementById("app-scroll");
    scroller.scrollTop = 0;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const before = stats.getBoundingClientRect().top;
    scroller.scrollTop = 600;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const after = stats.getBoundingClientRect().top;
    const scrolled = head.classList.contains("scrolled");
    const rest = document.querySelector("#app-content > :not(.pinned-head):not(.test-spacer):not(.page-strip):not([hidden])");
    scroller.scrollTop = 0;
    spacer.remove();
    await new Promise(r => requestAnimationFrame(r));
    return { head: true, ...inside, stays: Math.abs(after - before) < 1, scrolled, restScrolls: !!rest };
}, back);

run({ prefix: "finrev", workoutName: "Fin Day", exercises: 2 }, "#/workouts", async t => {
    const { page, check } = t;
    await t.startWorkout();
    const names = await page.$$eval(".exercise-card .exercise-card-title", els => els.map(e => e.textContent));

    // Two sets on the first exercise: 60 × 8, 70 × 5
    for (const [w, r] of [[60, 8], [70, 5]]) {
        await page.click(".exercise-card.active .add-set-btn");
        const row = (await page.$$(".exercise-card.active .set-input-row")).pop();
        const posted = t.response("POST", /\/sets\?exerciseId=/);
        await (await row.$(".weight-input")).type(String(w));
        await (await row.$(".reps-input")).type(String(r));
        await page.evaluate(() => document.activeElement.blur());
        await posted;
    }

    for (let i = 0; i < 4 && !(await page.$("#summary-finish-btn")); i++) {
        await page.click("#exercise-nav-next");
        await t.settle();
    }
    await page.waitForSelector("#finish-rows .finish-row");
    await t.settle();
    const v = await page.evaluate(() => ({
        back: document.getElementById("summary-top-back-btn").textContent.trim(),
        home: getComputedStyle(document.getElementById("workout-home-btn")).display,
        title: document.querySelector(".workout-title-row h2").textContent,
        stats: [...document.querySelectorAll(".finish-stats .stat-value")].map(s => s.textContent.trim()),
        rows: [...document.querySelectorAll(".finish-row")].map(r => ({
            name: r.querySelector(".finish-row-name").textContent,
            sub: r.querySelector(".finish-row-sub").textContent,
            count: r.querySelector(".finish-row-count").textContent,
            none: r.classList.contains("none")
        })),
        pills: getComputedStyle(document.getElementById("exercise-pills")).display,
        fits: document.documentElement.scrollWidth <= 390
    }));
    check("Back says the last exercise; no ‹ Home", v.back === names[1] && v.home === "none", JSON.stringify(v));
    check("title: Finish Fin Day?", v.title === "Finish Fin Day?", v.title);
    check("totals: 2 sets, 13 reps, 830 kg, 1 of 2", v.stats.join("|") === "2|13|830kg|1of 2", v.stats.join("|"));
    check("a row with its sets and best", v.rows[0].name === names[0] && v.rows[0].count === "2 sets" && v.rows[0].sub === "Best 70 kg × 5",
        JSON.stringify(v.rows[0]));
    check("no sets: faded, left out", v.rows[1].none && v.rows[1].sub === "No sets, left out" && v.rows[1].count === "",
        JSON.stringify(v.rows[1]));
    check("no pills on the review", v.pills === "none");
    check("fits at 390px", v.fits);
    await t.shot("finish-review");
    const pin = await pinnedTop(page, "#summary-top-back-btn");
    check("pinned: Back, the name and the four boxes stay put, the rest scrolls",
        pin.head && pin.sticky && pin.back && pin.title && pin.boxes === 4 && pin.stays && pin.scrolled, JSON.stringify(pin));

    // A row goes to its exercise; the page is the exercise page again
    await page.click(".finish-row:nth-child(1)");
    await page.waitForSelector(".exercise-card.active");
    const back = await page.evaluate(() => ({
        title: document.querySelector(".workout-title-row h2").textContent,
        active: document.querySelector(".exercise-card.active .exercise-card-title").textContent,
        home: getComputedStyle(document.getElementById("workout-home-btn")).display !== "none"
    }));
    check("a row opens its exercise, with the name and ‹ Home back", back.title === "Fin Day" && back.active === names[0] && back.home,
        JSON.stringify(back));
    check("an exercise: the top stays pinned, no totals left in it",
        !!(await page.$("#live-head.pinned-head #exercise-pills")) && (await page.$$eval("#review-stats .stat-box", b => b.length)) === 0);

    // Back on the review goes to the last exercise (the review stays in
    // the page, hidden, while an exercise shows)
    const onReview = () => page.evaluate(() => document.getElementById("summary-finish-btn")?.offsetParent != null);
    for (let i = 0; i < 4 && !(await onReview()); i++) {
        await page.click("#exercise-nav-next");
        await t.settle();
    }
    await page.click("#summary-top-back-btn");
    await page.waitForSelector(".exercise-card.active");
    check("Back: the last exercise",
        (await page.$eval(".exercise-card.active .exercise-card-title", e => e.textContent)) === names[1]);
});
