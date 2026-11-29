/* Block apps: how long a block lasts, Unblock now, and the notifications
   (utils/focus.js, utils/reminders.js, views/blockApps.js), with the
   stand-in plugins (healthStub.cjs focus): the block ends 2h 30m after the
   workout's start unless another time is picked (the phone is told the
   end, and an "Apps unblocked" notification is set for it); a workout
   past its time isn't blocked; Unblock now lifts it until the workout
   ends, and the phone refuses to block again meanwhile; logging a set
   sets "Rest's over" for the rest's end and "Still training?" for 15
   minutes before an idle workout would end itself; Discard forgets both. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");

const MIN = 60 * 1000;

run({ prefix: "blocktime", workoutName: "Timed Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const focus = () => page.evaluate(() => window.__focusStub && { ...window.__focusStub });
    const reminders = () => page.evaluate(() => ({ ...(window.__reminders || {}) }));
    const startedAt = () => page.evaluate(() => JSON.parse(localStorage.getItem("fitness.startedWorkout") || "null"));
    const near = (a, b, slack = 5000) => typeof a === "number" && Math.abs(a - b) <= slack;
    async function reloadAt(hash) {
        if (hash) await page.evaluate(h => { location.hash = h; }, hash);
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await t.settle();
    }

    // Block apps on, 3 apps allowed, from the start
    await installHealthStub(page, { focus: { authorized: true, allowedCount: 3, grant: true } });
    await page.evaluate(() => localStorage.setItem("fitness.blockApps", "1"));
    await reloadAt("#/settings/focus");
    await page.waitForSelector('#focus-switch[aria-checked="true"]');
    check("page: Unblock after, 2h 30m picked", await page.$eval("#focus-time", e => !e.hidden)
        && (await page.$eval("#focus-time .rest-timer-chip.mine", e => e.textContent)) === "2h 30m");
    check("…chips 1h to 3h", (await page.$$eval("#focus-time .rest-timer-chip", cs => cs.map(c => c.textContent).join(","))) === "1h,1h 30m,2h,2h 30m,3h");
    check("…no Unblock now with no workout", await page.$eval("#focus-now", e => e.hidden));
    await t.shot("block-time-01-page");

    // 1. Start: blocked until 2h 30m after the start, with the notification
    await t.startWorkout();
    await t.settle();
    let started = (await startedAt()).startedAt;
    let f = await focus();
    check("Start: blocked until start + 2h 30m", f.blocking && near(f.endsAt, started + 150 * MIN, 1), JSON.stringify({ f, started }));
    let r = await reminders();
    check("…'Apps unblocked' set for then", r["focus-end"] && r["focus-end"].at === f.endsAt
        && r["focus-end"].title === "Apps unblocked" && /2h 30m block is up/.test(r["focus-end"].body), JSON.stringify(r["focus-end"]));

    // 2. Another time mid-workout: the end moves
    await reloadAt("#/settings/focus");
    await page.waitForSelector("#focus-now:not([hidden])");
    check("in a workout: Unblock now shows", true);
    await page.evaluate(() => [...document.querySelectorAll("#focus-time .rest-timer-chip")].find(c => c.textContent === "1h").click());
    await t.settle();
    f = await focus();
    check("1h picked: the end moves to start + 1h", near(f.endsAt, started + 60 * MIN, 1), JSON.stringify(f));
    r = await reminders();
    check("…and the notification with it", r["focus-end"] && r["focus-end"].at === f.endsAt && /1h block/.test(r["focus-end"].body));
    await page.click("#focus-back-btn");
    await page.waitForSelector("#settings-focus-btn:not([hidden])");
    await t.waitFor(() => /1h/.test(document.getElementById("settings-focus-btn-sub").textContent));
    check("Settings row: On · 1h · 3 apps allowed",
        (await page.$eval("#settings-focus-btn-sub", e => e.textContent)) === "On · 1h · 3 apps allowed",
        await page.$eval("#settings-focus-btn-sub", e => e.textContent));

    // 3. Past its time (started 2 hours ago, 1h picked): not blocked
    await page.evaluate(ms => {
        const s = JSON.parse(localStorage.getItem("fitness.startedWorkout"));
        s.startedAt = Date.now() - ms;
        localStorage.setItem("fitness.startedWorkout", JSON.stringify(s));
    }, 120 * MIN);
    await reloadAt("#/settings/focus");
    f = await focus();
    check("time up: unblocked", f.blocking === false, JSON.stringify(f));
    check("…its notification no longer set", !(await reminders())["focus-end"]);
    check("…no Unblock now", await page.$eval("#focus-now", e => e.hidden));

    // 4. Unblock now: lifted until the workout ends
    await page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem("fitness.startedWorkout"));
        s.startedAt = Date.now();
        localStorage.setItem("fitness.startedWorkout", JSON.stringify(s));
    });
    await reloadAt("#/settings/focus");
    check("started again just now: blocked", (await focus()).blocking === true);
    await page.waitForSelector("#focus-now:not([hidden])");
    await page.click("#focus-unblock-btn");
    await t.settle();
    f = await focus();
    check("Unblock now: unblocked, paused", f.blocking === false && f.paused === true, JSON.stringify(f));
    check("…'Apps unblocked' no longer set", !(await reminders())["focus-end"]);
    check("…says so", (await page.$eval("#focus-unblock-label", e => e.textContent)) === "Apps unblocked"
        && (await page.$eval("#focus-unblock-sub", e => e.textContent)) === "Until this workout ends"
        && (await page.$eval("#focus-unblock-btn", b => b.getAttribute("aria-disabled"))) === "true");
    await t.shot("block-time-02-unblocked");
    await reloadAt("#/settings/focus");
    check("reload: still unblocked (the phone refuses)", (await focus()).blocking === false);

    // 5. Rest and idle notifications from a logged set
    await t.startWorkout();
    // Never done before: no rows yet, so Add set.
    await page.waitForSelector(".exercise-card.active .add-set-btn", { timeout: 15000 });
    await t.settle();
    if (!(await page.$(".exercise-card.active .set-input-row"))) await page.click(".exercise-card.active .add-set-btn");
    const row = (await page.$$(".exercise-card.active .set-input-row")).pop();
    await (await row.$(".weight-input")).type("40");
    await (await row.$(".reps-input")).type("8");
    const posted = t.response("POST", /\/sets\?exerciseId=/);
    await page.evaluate(() => document.activeElement.blur());
    await posted;
    await t.settle();
    r = await reminders();
    const restEnds = await page.evaluate(() => Number(localStorage.getItem("restTimerEndsAt")) || null);
    check("set logged: 'Rest's over' at the rest's end", r.rest && r.rest.title === "Rest's over"
        && (restEnds === null || r.rest.at === restEnds), JSON.stringify({ rest: r.rest, restEnds }));
    const last = await page.evaluate(async () => (await import("./src/state.js")).state.currentLastActivityAt);
    check("…'Still training?' 15 min before the 5-hour auto-end",
        r.idle && r.idle.title === "Still training?" && near(r.idle.at, last + 5 * 60 * MIN - 15 * MIN, 1), JSON.stringify({ idle: r.idle, last }));

    // 6. Discard: both forgotten, the pause ends, nothing blocked
    await page.click(".workout-title-row .more-btn");
    await page.click(".action-menu-item.danger:last-child");
    await page.waitForSelector(".modal-confirm");
    await page.click(".modal-confirm");
    await t.settle();
    r = await reminders();
    check("Discard: no rest or idle notification left", !r.rest && !r.idle, JSON.stringify(r));
    f = await focus();
    check("…unblocked, pause over", f.blocking === false && f.paused === false, JSON.stringify(f));
});
