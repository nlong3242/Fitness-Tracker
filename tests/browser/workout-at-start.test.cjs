/* The workout goes to the server at Start (views/activeWorkout.js
   prepareStart, session.js openSession): Start makes the session, beside
   fetching the page's data rather than before it; with nothing logged it's
   in progress everywhere, survives a reload and logging out and back in;
   deleting the last set keeps it, the stopwatch still counting; Finish
   with nothing logged and Discard remove it; a create that fails opens
   nothing; and auto-end (autoEnd.js) removes an empty one with a notice,
   or, when the server already removed it (404), clears it here quietly,
   once. */
const { run } = require("./harness.cjs");

const isCreate = (method, url) => method === "POST" && /\/workouts\/\d+\/sessions$/.test(url);

run({ prefix: "atstart", workoutName: "Start Day", exercises: 2 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    /* The API with the page's own login: the test logs out and back in,
       which ends t.api's. { status, body }. */
    const api = (method, path, body) => page.evaluate(async (m, p, b) => {
        const base = (await import("./src/config.js")).API_BASE;
        const r = await fetch(base + p, { method: m, body: b ? JSON.stringify(b) : undefined, headers: {
            "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("fitness.authToken")}` } });
        const text = await r.text();
        return { status: r.status, body: text ? JSON.parse(text) : null };
    }, method, path, body || null);
    const unfinished = async () => (await api("GET", "/sessions/unfinished")).body;
    const setsOf = async id => (await api("GET", `/sessions/${id}/sets`)).body;
    const toHome = async () => {
        await page.click("#workout-home-btn");
        await page.waitForSelector("#home-greeting");
        await t.settle();
    };
    const discard = async () => {
        await page.click(".workout-title-row .more-btn");
        await page.click(".action-menu-item.danger:last-child");
        await page.waitForSelector(".modal-confirm");
        const question = await page.$eval(".modal-message", e => e.textContent);
        await page.click(".modal-confirm");
        await t.settle();
        return question;
    };

    // 1. Start makes the session; the page's data is asked for before the
    //    create has answered (its answer held back 800 ms)
    let createAnswered = false;
    let dataAskedFirst = null;
    t.setOnRequest((req, url) => {
        if (/\/start-data/.test(url) && dataAskedFirst === null) dataAskedFirst = !createAnswered;
        if (!isCreate(req.method(), url)) return false;
        setTimeout(() => { createAnswered = true; req.continue({ url }); }, 800);
        return true;
    });
    await t.startWorkout();
    await t.settle();
    t.setOnRequest(null);
    const open = await unfinished();
    check("Start: the workout is in progress on the server", open && open.workoutId === workout.id, JSON.stringify(open));
    check("…with no sets", open && (await setsOf(open.id)).length === 0);
    check("…the page's data asked for beside the create, not after it", dataAskedFirst === true, String(dataAskedFirst));

    // 2. Home: in progress with nothing logged; and after a reload
    await toHome();
    const sub = () => page.$eval("#home-card-sub", e => e.textContent).catch(() => "");
    check("Home: Resume, nothing logged yet", !!(await page.$(".home-card-btn.live")) && /^Nothing logged yet/.test(await sub()), await sub());
    await t.reloadAt("#/home");
    await page.waitForSelector(".home-card-btn.live", { timeout: 15000 });
    check("…still so after a reload", /^Nothing logged yet/.test(await sub()), await sub());

    // 3. Logging out and back in keeps it (it lived only on the device before)
    const me = (await api("GET", "/auth/me")).body;
    await t.reloadAt("#/settings");
    await page.waitForSelector("#settings-logout-btn");
    await page.click("#settings-logout-btn");
    await page.waitForSelector(".modal-confirm");
    await page.click(".modal-confirm");
    await page.waitForSelector("#auth-password", { timeout: 15000 });
    await page.type("#auth-email", me.email);
    await page.type("#auth-password", "password123");
    await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded" }).catch(() => {}), page.click("#auth-submit")]);
    await t.appStarted();
    await page.evaluate(() => { location.hash = "#/home"; });
    const back = await t.waitFor(() => !!document.querySelector(".home-card-btn.live"), undefined, { timeout: 15000 });
    check("logged out and back in: still in progress", back && (await unfinished()).id === open.id);

    // 4. Deleting the last set keeps it in progress, the stopwatch counting on
    await t.startWorkout();
    await t.logSet(40, 8);
    const watchBefore = await page.$eval("#workout-stopwatch", e => e.textContent);
    await page.click(".exercise-card.active .set-input-row.saved .set-input-cancel");
    await t.waitFor(() => !document.querySelector(".exercise-card.active .set-input-row.saved"));
    await t.settle();
    const stillOpen = (await api("GET", "/sessions/unfinished")).body;
    check("deleting the last set: still in progress, the same session", stillOpen && stillOpen.id === open.id
        && (await api("GET", `/sessions/${open.id}/sets`)).body.length === 0, JSON.stringify(stillOpen));
    const watchAfter = await page.$eval("#workout-stopwatch", e => e.textContent);
    const sec = s => s.split(":").reduce((a, b) => a * 60 + Number(b), 0);
    check("…the stopwatch kept counting", sec(watchAfter) >= sec(watchBefore), `${watchBefore} → ${watchAfter}`);

    // 5. Finish with nothing logged: no history, nothing in progress
    await t.toReview();
    await page.click("#summary-finish-btn");
    await page.waitForFunction(() => !document.querySelector(".exercise-card") && !document.getElementById("summary-finish-btn"), { timeout: 15000 });
    await t.settle();
    check("Finish with nothing logged: nothing in progress", (await api("GET", "/sessions/unfinished")).status === 204);
    const finished = (await api("GET", `/workouts/${workout.id}/sessions`)).body;
    check("…and nothing in history", (finished.content || finished).length === 0, JSON.stringify(finished));

    // 6. Discard with nothing logged: the plain question, and it's gone
    await t.startWorkout();
    const q = await discard();
    check("Discard, nothing logged: the plain question", q === "Discard this workout?", q);
    check("…and it's gone", (await api("GET", "/sessions/unfinished")).status === 204);

    // 7. A create that fails: the notice, nothing opens, nothing in progress
    t.setOnRequest((req, url) => {
        if (!isCreate(req.method(), url)) return false;
        req.respond({ status: 500, contentType: "application/json", body: "{}" });
        return true;
    });
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(`[aria-label="Start ${workout.name}"]`);
    await t.settle();
    await page.click(`[aria-label="Start ${workout.name}"]`);
    await page.waitForSelector(".modal-message", { timeout: 15000 });
    check("create fails: Couldn't start", /Couldn't start this workout/.test(await page.$eval(".modal-message", e => e.textContent)));
    await page.click(".modal-confirm");
    await t.settle();
    t.setOnRequest(null);
    check("…no workout opens", (await page.$(".exercise-card")) === null);
    check("…none in progress", (await api("GET", "/sessions/unfinished")).status === 204
        && !(await page.$('#bottom-nav [data-tab="home"].live')));

    // 8. Auto-end, nothing logged: removed, with its own notice
    await t.startWorkout();
    const empty = (await api("GET", "/sessions/unfinished")).body;
    await toHome();
    const sixHours = () => page.evaluate(() => {
        const realNow = Date.now.bind(Date);
        Date.now = () => realNow() + 6 * 60 * 60 * 1000;
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await sixHours();
    await page.waitForSelector(".modal-message", { timeout: 15000 });
    const note = await page.$eval(".modal-message", e => e.textContent);
    check("auto-end, nothing logged: 'was closed', not 'ended'", note === "Start Day was closed: nothing was logged for 5 hours.", note);
    await page.click(".modal-confirm");
    await t.settle();
    check("…removed: nothing in progress", (await api("GET", "/sessions/unfinished")).status === 204);
    check("…nothing in history", (await api("GET", `/sessions/${empty.id}`)).status === 404);
    await page.reload({ waitUntil: "domcontentloaded" }); // the real clock back
    await t.appStarted();

    // 9. Auto-end of one the server already removed (404): cleared here,
    //    no notice, asked once (not every minute)
    await t.startWorkout();
    const gone = (await api("GET", "/sessions/unfinished")).body;
    await toHome();
    await api("DELETE", `/sessions/${gone.id}`);
    let asks = 0;
    page.on("request", r => { if (r.method() === "POST" && /discard-if-empty$/.test(r.url())) asks++; });
    await sixHours();
    const cleared = await t.waitFor(() => !document.querySelector('#bottom-nav [data-tab="home"].live'), undefined, { timeout: 15000 });
    await t.settle();
    check("auto-end, already gone: no longer in progress here", cleared);
    check("…without a notice", (await page.$(".modal-message")) === null);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await t.settle();
    check("…and not asked again", asks === 1, `${asks} asks`);
});
