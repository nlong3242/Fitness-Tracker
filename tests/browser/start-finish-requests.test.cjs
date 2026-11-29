/* Starting and finishing a workout are one request each, so a far-away
   server costs one round trip, not several in a row: Start asks
   /workouts/{id}/start-data (the exercises, last time's sets, where the
   others were last done), and Finish posts /finish with syncCalendar, the
   server ticking the plan off on the calendar in the same request. Checked
   by recording the page's requests, and the calendar on the server. */
const { run } = require("./harness.cjs");

run({ prefix: "onereq", workoutName: "One Req Day", exercises: 2 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const today = new Date().toLocaleDateString("en-CA");
    const [first] = await t.api("GET", `/workouts/${workout.id}/exercises`);

    // Last time: 50 × 5 on the first exercise. Today: the workout planned.
    const before = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
    await t.api("POST", `/sessions/${before.id}/sets?exerciseId=${first.id}`, { weight: 50, reps: 5 });
    await t.api("POST", `/sessions/${before.id}/finish`, {});
    const plan = await t.api("POST", "/scheduled-workouts", { date: today, workoutId: workout.id });

    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await t.settle();

    // Every request the page sends from now on: "METHOD /path?query".
    const record = () => page.evaluate(() => {
        window.__requests = [];
        if (window.__recording) return;
        window.__recording = true;
        const real = window.fetch;
        window.fetch = (url, opts) => {
            const u = new URL(String(url), location.href);
            window.__requests.push(`${(opts && opts.method) || "GET"} ${u.pathname}${u.search}`);
            return real(url, opts);
        };
    });
    const requests = () => page.evaluate(() => window.__requests.slice());

    // 1. Start: one request for the page
    await record();
    await t.startWorkout();
    await t.settle();
    let sent = await requests();
    const start = sent.filter(r => /\/workouts\/\d+\/(start-data|exercises)|last-sets|last-done|\/sessions\/\d+\/sets/.test(r));
    check("Start: one request for the page (start-data)", start.length === 1 && /^GET \/workouts\/\d+\/start-data/.test(start[0]),
        JSON.stringify(start));
    const hint = await page.$eval(".exercise-card.active .set-input-row .weight-input", el => el.placeholder).catch(() => null);
    check("…with last time's sets as hints (50)", hint === "50", String(hint));

    // Log a set, so there's a session to finish.
    const row = await page.$(".exercise-card.active .set-input-row");
    await (await row.$(".weight-input")).type("55");
    await (await row.$(".reps-input")).type("5");
    const posted = t.response("POST", /\/sets\?exerciseId=/);
    await page.evaluate(() => document.activeElement.blur());
    await posted;
    await t.settle();

    // 2. Finish: one request, the calendar ticked off on the server
    for (let i = 0; i < 4 && !(await page.$("#summary-finish-btn")); i++) {
        await page.click("#exercise-nav-next");
        await t.settle();
    }
    await page.waitForSelector("#summary-finish-btn");
    await record();
    await page.click("#summary-finish-btn");
    check("Finish: the summary", await t.waitFor(() => !!document.querySelector(".summary-exercise-card"), null, { timeout: 15000 }));
    await t.settle();
    sent = await requests();
    const writes = sent.filter(r => !r.startsWith("GET "));
    check("Finish: one write, the finish", writes.length === 1 && /^POST \/sessions\/\d+\/finish$/.test(writes[0]), JSON.stringify(writes));
    check("…no calendar requests from the app", !sent.some(r => r.includes("/scheduled-workouts")), JSON.stringify(sent));
    const entries = await t.api("GET", `/scheduled-workouts/by-date/${today}`);
    const mine = entries.filter(e => e.workoutId === workout.id);
    check("…the day's plan is done, linked to the session (no second entry)",
        mine.length === 1 && mine[0].id === plan.id && mine[0].status === "COMPLETED" && mine[0].sessionId != null,
        JSON.stringify(mine));
});
