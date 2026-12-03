/* Past sessions (views/pastSessions.js): a card per month, a row per
   session with its day, sets · volume, a Best volume tag on the one with
   the most, the time under it and a plain ⋮; ten at a time, then Show
   older sessions. Sessions can only be started today through the API, so
   all of them share today's month. */
const { run } = require("./harness.cjs");

run({ prefix: "past", workoutName: "Past Day", exercises: 1 }, "#/home", async t => {
    const { page, check, workout } = t;
    const exercise = (await t.api("GET", `/workouts/${workout.id}/exercises`))[0];

    // 11 finished sessions: the 4th (weight 100) has the most volume.
    const made = [];
    for (let i = 0; i < 11; i++) {
        const s = await t.api("POST", `/workouts/${workout.id}/sessions`);
        await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${exercise.id}`, { weight: i === 3 ? 100 : 50, reps: 10 });
        if (i % 2 === 0) await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${exercise.id}`, { weight: 50, reps: 8 });
        await t.api("POST", `/sessions/${s.id}/finish`);
        made.push(s.id);
    }

    await page.evaluate(id => { location.hash = `#/workouts/${id}/sessions`; }, workout.id);
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector(".session-row");
    await t.settle();

    const view = () => page.evaluate(() => ({
        title: document.querySelector(".page-title").textContent,
        sub: document.getElementById("past-sub").textContent,
        back: document.getElementById("past-sessions-back-btn").textContent.trim(),
        months: [...document.querySelectorAll("#session-list .section-label")].map(l => l.textContent.replace(/\s+/g, " ").trim()),
        cards: document.querySelectorAll(".past-card").length,
        rows: [...document.querySelectorAll(".session-row")].map(r => ({
            id: Number(r.dataset.id),
            main: r.querySelector(".session-main").textContent.replace(/\s+/g, " ").trim(),
            best: !!r.querySelector(".best-tag"),
            dnum: r.querySelector(".session-dnum").textContent,
            time: r.querySelector(".session-length") ? r.querySelector(".session-length").textContent : null
        })),
        older: !document.getElementById("load-more-sessions").hidden,
        boxBg: getComputedStyle(document.querySelector(".session-row .more-box")).backgroundColor,
        boxBorder: getComputedStyle(document.querySelector(".session-row .more-box")).borderTopStyle,
        fits: document.documentElement.scrollWidth <= 390
    }));
    let v = await view();
    const month = new Date().toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    check("title and how many", v.title === "Past sessions" && v.sub === "Past Day · 11 sessions", `${v.title} / ${v.sub}`);
    check("Back says the workout", v.back === "Past Day", v.back);
    check("ten, under this month in one card", v.rows.length === 10 && v.cards === 1 && v.months.join() === `${month} 10`, v.months.join());
    check("newest first", v.rows[0].id === made[10]);
    check("sets · volume", v.rows[0].main === "2 sets · 900 kg" && v.rows[1].main === "1 set · 500 kg", v.rows.slice(0, 2).map(r => r.main).join(" | "));
    check("today's date in the day box", v.rows[0].dnum === String(new Date().getDate()));
    check("a time on each", v.rows.every(r => /^\d+:\d\d$/.test(r.time)));
    check("Best volume only on the most", v.rows.filter(r => r.best).map(r => r.id).join() === String(made[3]));
    check("the ⋮ has no box", v.boxBg === "rgba(0, 0, 0, 0)" && v.boxBorder === "none", `${v.boxBg} ${v.boxBorder}`);
    check("fits at 390px", v.fits);
    check("Show older sessions", v.older);
    await t.shot("past-sessions");

    await page.evaluate(() => document.getElementById("load-more-sessions").click());
    await page.waitForFunction(() => document.querySelectorAll(".session-row").length === 11);
    v = await view();
    check("the older one joins the same month card", v.cards === 1 && v.months.join() === `${month} 11` && !v.older, v.months.join());

    // ⋮ → Delete: gone, the count follows.
    await page.evaluate(id => document.querySelector(`.session-row[data-id="${id}"] .more-btn`).click(), made[0]);
    await page.waitForSelector(".action-menu-item");
    await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent === "Delete session").click());
    await page.waitForSelector(".modal-confirm");
    await t.settle();
    await page.click(".modal-confirm");
    await page.waitForFunction(() => /10 sessions/.test(document.getElementById("past-sub").textContent));
    check("deleted", !(await page.$(`.session-row[data-id="${made[0]}"]`)));

    // A row opens its summary.
    await t.tap(`.session-row[data-id="${made[3]}"]`);
    await page.waitForFunction(() => /#\/workouts\/\d+\/sessions\/\d+/.test(location.hash));
    check("a row opens its summary", page.url().includes(`/sessions/${made[3]}`));

    // The summary: the workout as its title, the four numbers in one 2×2
    // card, what they compare with, a card per exercise.
    await page.waitForSelector(".summary-exercise-card .summary-set-row");
    await page.waitForFunction(() => !document.getElementById("summary-vs").hidden);
    await t.settle();
    const sum = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll(".stat-box")].map(b => b.getBoundingClientRect());
        return {
            title: document.querySelector(".page-title").textContent.trim(),
            stats: [...document.querySelectorAll(".stat-value")].map(v => v.textContent.replace(/\s+/g, " ").trim()),
            // one slim row while pinned, each number inside its box
            grid: boxes.length === 4 && boxes.every(b => b.top === boxes[0].top)
                && [...document.querySelectorAll(".stat-box")].every(b => b.scrollWidth <= b.clientWidth),
            vs: document.getElementById("summary-vs").textContent,
            head: document.querySelector(".summary-exercise-head").textContent.replace(/\s+/g, " ").trim(),
            setNum: document.querySelector(".summary-set-row .summary-set-num").textContent.trim(),
            fits: document.documentElement.scrollWidth <= 390
        };
    });
    const today = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    check("summary: just the workout as the title", sum.title === "Past Day", sum.title);
    check("summary: four numbers in one row, each fits", sum.grid, JSON.stringify(sum.stats));
    check("summary: volume with kg and the change under it", /^1,000kg \(\+100\)$/.test(sum.stats[3]), sum.stats[3]);
    check("summary: what it compares with", sum.vs === `Compared with ${today}`, sum.vs);
    check("summary: name and count on one line, sets numbered", /1 set$/.test(sum.head) && sum.setNum === "1", `${sum.head} / ${sum.setNum}`);
    check("summary: fits at 390px", sum.fits);
    await t.shot("summary");
});
