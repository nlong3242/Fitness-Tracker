/* Pages show at once rather than after the server answers (the old page
   used to stay up until then): a request is held back and the page must
   already be there. Summary: its frame first, then every card together.
   Workout page: blank rows the height of real ones on a first visit, the
   list from earlier on a later one, but never a list older than a change
   made in the app. Calendar: the month without waiting for the workouts.
   Library: an exercise opened before opens without waiting. Home opened
   again: filled at once from before. */
const { run } = require("./harness.cjs");

run({ prefix: "instant", workoutName: "Leg Day", exercises: 3 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const exs = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const s = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
    for (const ex of exs) {
        await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex.id}`, ex.logType === "REPS" ? { reps: 10 } : { weight: 50, reps: 10 });
    }
    await t.api("POST", `/sessions/${s.id}/finish`, {});
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector(".workout-row");
    await t.settle();

    // Hold back GETs whose path matches; release() lets them all go.
    let holding = null;
    let held = [];
    t.setOnRequest((req, url) => {
        if (!holding || req.method() !== "GET" || !holding.test(url)) return false;
        held.push(() => req.continue({ url }));
        return true;
    });
    const hold = re => { holding = re; };
    const release = () => { holding = null; held.splice(0).forEach(go => go()); };
    const waitHeld = async () => {
        for (let i = 0; i < 100 && held.length === 0; i++) await new Promise(r => setTimeout(r, 20));
        return held.length > 0;
    };

    // Workout page, first visit: placeholders, one per exercise, as tall as real rows
    hold(new RegExp(`/workouts/${workout.id}/exercises$`));
    await t.tap(".workout-row-text");
    check("first visit: the page shows while its list is held", await page.waitForSelector("#workout-back-btn", { timeout: 3000 }).then(() => true, () => false));
    check("its request is being held", await waitHeld());
    const blank = await page.evaluate(() => ({
        n: document.querySelectorAll("#exercise-list .row-placeholder").length,
        h: [...document.querySelectorAll("#exercise-list .row-placeholder")].map(r => Math.round(r.getBoundingClientRect().height)),
        start: !document.getElementById("workout-start-btn").disabled
    }));
    check("a blank row per exercise", blank.n === 3, JSON.stringify(blank));
    check("Start can already be pressed", blank.start);
    await t.shot("instant-01-workout-placeholders");
    release();
    await page.waitForSelector("#exercise-list .exercise-row:not(.row-placeholder)");
    const real = await page.$$eval("#exercise-list .exercise-row", rows => rows.map(r => Math.round(r.getBoundingClientRect().height)));
    check("real rows replace them at the same height", real.length === 3 && real.every((h, i) => h === blank.h[i]), `${blank.h} → ${real}`);

    // Back, then again: the list from before shows while the server's is held
    await t.settle();
    await page.click("#workout-back-btn");
    await page.waitForSelector(".workout-row");
    await t.settle();
    hold(new RegExp(`/workouts/${workout.id}/exercises$`));
    await t.tap(".workout-row-text");
    await page.waitForSelector("#workout-back-btn");
    check("second visit: the real list at once", await page.$$eval("#exercise-list .exercise-row:not(.row-placeholder)", r => r.length) === 3);
    release();
    await t.settle();

    // A change made in the app: the earlier list is no longer used
    await page.click("#exercise-list .exercise-row:last-child .more-btn");
    await page.waitForSelector(".action-menu-item.danger");
    await page.click(".action-menu-item.danger");
    await page.waitForSelector(".modal-confirm");
    await page.click(".modal-confirm");
    await page.waitForFunction(() => document.querySelectorAll("#exercise-list .exercise-row").length === 2);
    await t.settle();
    await page.click("#workout-back-btn");
    await page.waitForSelector(".workout-row");
    await t.settle();
    hold(new RegExp(`/workouts/${workout.id}/exercises$`));
    await t.tap(".workout-row-text");
    await page.waitForSelector("#workout-back-btn");
    const after = await page.$$eval("#exercise-list .exercise-row", rows => rows.map(r => r.classList.contains("row-placeholder")));
    check("after removing one: blanks, never the old list of 3", after.length === 2 && after.every(Boolean), JSON.stringify(after));
    release();
    await page.waitForFunction(() => document.querySelectorAll("#exercise-list .exercise-row:not(.row-placeholder)").length === 2);
    await t.settle();

    // Summary: the frame while the sets are held, then every card together
    await page.click(".page-top .more-btn");
    await page.waitForSelector(".action-menu-item");
    await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(b => /past/i.test(b.textContent)).click());
    await page.waitForSelector(".session-row");
    await t.settle();
    hold(/\/sessions\/\d+\/sets$/);
    await t.tap(".session-row");
    check("summary: the page shows while its sets are held", await page.waitForSelector("#summary-back-btn", { timeout: 3000 }).then(() => true, () => false));
    check("its request is being held", await waitHeld());
    const frame = await page.evaluate(() => ({
        title: document.querySelector(".page-title").textContent.trim(),
        stats: [...document.querySelectorAll(".stat-value")].map(v => v.textContent.trim()),
        cards: document.querySelectorAll(".summary-exercise-card").length
    }));
    check("title and blank stats, no cards yet", /Leg Day/.test(frame.title) && frame.stats.every(v => v === "–") && frame.cards === 0, JSON.stringify(frame));
    await t.shot("instant-02-summary-frame");
    const cardCounts = page.evaluate(() => new Promise(resolve => {
        const seen = [];
        const box = document.getElementById("summary-exercises");
        new MutationObserver(() => {
            seen.push(box.querySelectorAll(".summary-exercise-card").length);
            if (seen[seen.length - 1] > 0) resolve(seen);
        }).observe(box, { childList: true });
    }));
    release();
    const counts = await cardCounts;
    // All 3 as logged (removing one from the workout later doesn't change a past one)
    check("the cards arrive together, not one by one", counts[0] === 3, JSON.stringify(counts));
    await t.settle();
    const stats = await page.$$eval(".stat-value", v => v.map(x => x.textContent.trim()));
    check("stats filled in", stats[0].startsWith("3") && !stats.includes("–"), JSON.stringify(stats));

    // Calendar: the month without waiting for the workout list
    await t.backToTabs();
    hold(/\/workouts$/);
    await page.click('#bottom-nav [data-tab="calendar"]');
    check("calendar: the month shows while the workouts are held", await page.waitForSelector(".calendar-grid", { timeout: 3000 }).then(() => true, () => false));
    release();
    await t.settle();

    // Library: an exercise opened before opens without waiting
    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector(".library-row");
    await t.settle();
    const firstId = await page.$eval(".library-row", r => r.dataset.id);
    await t.tap(".library-row");
    await page.waitForSelector(".page-top .back-link");
    await page.waitForFunction(id => location.hash === `#/exercises/${id}`, {}, firstId);
    await t.settle();
    await page.click(".page-top .back-link");
    await page.waitForSelector(".library-row");
    await t.settle();
    hold(new RegExp(`/exercises/${firstId}$`));
    await t.tap(`.library-row[data-id="${firstId}"]`);
    check("library: one opened before opens at once", await page.waitForFunction(id => location.hash === `#/exercises/${id}`, { timeout: 3000 }, firstId).then(() => true, () => false));
    release();
    await t.settle();

    /* Home again: filled at once from its last load, not a "–" on every
       card. (Loaded here, after the exercise removed above: a change in
       the app means its earlier data isn't trusted.) */
    // The exercise page has no tab bar: Back first.
    await page.click(".page-top .back-link");
    await page.waitForSelector(".library-row");
    await t.settle();
    await page.click('#bottom-nav [data-tab="home"]');
    await page.waitForFunction(() => document.getElementById("home-week-foot").textContent.trim() !== "");
    await t.settle();
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-row");
    await t.settle();
    hold(/\/sessions\/overview|\/bodyweight\/summary/);
    await page.click('#bottom-nav [data-tab="home"]');
    await page.waitForSelector("#home-day-card");
    const home = await page.evaluate(() => ({
        card: (document.querySelector("#home-day-card .home-card-name") || {}).textContent,
        foot: document.getElementById("home-week-foot").textContent.trim(),
        last: document.getElementById("home-last-value").textContent.trim(),
        weightBadge: document.getElementById("home-weight-badge").textContent.trim()
    }));
    check("Home: its request is being held", await waitHeld());
    check("Home reopened: card, week line, rows and tiles already filled",
        home.card && home.card !== "–" && home.foot !== "" && home.last !== "–" && home.weightBadge !== "", JSON.stringify(home));
    release();
    await t.settle();

    /* Finish (a change, so nothing kept is trusted any more), then Back to
       Home: its data was loaded again while the summary showed. */
    await t.startWorkout();
    await page.waitForSelector(".exercise-card.active");
    await t.logSet(40, 8);
    await t.toReview();
    const finished = t.response("POST", /\/sessions\/\d+\/finish$/);
    await page.click("#summary-finish-btn");
    await finished;
    await page.waitForSelector(".task-flow #summary-back-btn", { visible: true });
    await t.settle();
    hold(/\/sessions\/overview|\/bodyweight\/summary/);
    await page.click("#summary-back-btn"); // to the Workouts list, where it was started
    await page.waitForSelector(".workout-row");
    await page.click('#bottom-nav [data-tab="home"]');
    await page.waitForSelector("#home-day-card");
    const back = await page.evaluate(() => ({
        card: document.getElementById("home-day-card").textContent.replace(/\s+/g, " ").trim(),
        foot: document.getElementById("home-week-foot").textContent.trim(),
        weightBadge: document.getElementById("home-weight-badge").textContent.trim()
    }));
    check("Home: its request is being held", await waitHeld());
    check("after Finish, Home is filled at once with both of today's workouts",
        /^2 \/ 3 sessions/.test(back.foot) && !/–/.test(back.card) && back.weightBadge !== "", JSON.stringify(back));
    release();
});
