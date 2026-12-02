/* The one-side rest (components/restTimer.js restAfterSet, set rows'
   partnerLogged, Settings → Timers): on a one-sided exercise the first side
   of a set starts the one-side rest (0:30 until set), the other side my
   time, as a finished set. Its own switch and length in Settings (the same
   card as the rest timer's); off, both sides get my time. A two-sided set
   always gets my time. */
const { run } = require("./harness.cjs");

run({ prefix: "sideRest", workoutName: "Side Rest", exercises: 1 }, "#/settings/rest", async t => {
    const { page, check, api, workout } = t;
    const all = await api("GET", "/exercises");
    const oneSide = all.find(e => e.builtIn && e.unilateral && e.logType === "WEIGHT_REPS");
    await api("POST", `/workouts/${workout.id}/exercises/${oneSide.id}/link`);

    // Settings: a second card under the rest timer, on at 0:30
    await page.waitForSelector("#side-rest-switch");
    await t.settle();
    const card = await page.evaluate(() => ({
        label: document.getElementById("side-rest-switch-label").textContent.trim(),
        on: document.getElementById("side-rest-switch").getAttribute("aria-checked"),
        value: document.getElementById("side-rest-settings-value").textContent,
        chips: document.querySelectorAll("#side-rest-settings-chips .rest-timer-chip").length,
        mine: document.querySelector("#side-rest-settings-chips .rest-timer-chip.mine")?.textContent,
        fits: document.documentElement.scrollWidth <= 390
    }));
    check("Settings: One-side rest, on, 0:30, the same quick times",
        card.label === "One-side rest" && card.on === "true" && card.value === "0:30" && card.chips === 8 && card.mine === "0:30" && card.fits,
        JSON.stringify(card));
    await t.shot("rest-side-01-settings");

    // + once: 0:45, saved on the account; the normal rest untouched
    let put = t.response("PUT", /\/profile\/side-rest$/);
    await page.click("#side-rest-settings-plus");
    await put;
    let profile = await api("GET", "/profile");
    check("+ saves 0:45 as the one-side rest only", profile.sideRestSeconds === 45 && profile.restSeconds === 180,
        JSON.stringify({ side: profile.sideRestSeconds, rest: profile.restSeconds }));
    await page.click("#rest-back-btn");
    await page.waitForSelector("#settings-rest-btn-sub");
    const sub = await page.$eval("#settings-rest-btn-sub", e => e.textContent);
    check("Settings says Rest 3:00 · one side 0:45", sub.startsWith("Rest 3:00 · one side 0:45 · "), sub);

    // In the workout: the one-sided exercise
    await t.startWorkout();
    await t.goToPill(2);
    const rows = ".exercise-card.active .set-input-row";
    const restLength = () => page.evaluate(() => Number(localStorage.getItem("restTimerTotal")) / 1000);
    const addSet = async () => {
        const before = (await page.$$(rows)).length;
        await page.click(".exercise-card.active .add-set-btn");
        await page.waitForFunction((s, n) => document.querySelectorAll(s).length === n + 2, {}, rows, before);
    };
    const logSide = async (label, weight, reps) => {
        const row = await page.evaluateHandle((s, l) => [...document.querySelectorAll(s)]
            .find(r => r.querySelector(".set-input-num").textContent.trim() === l), rows, label);
        const posted = t.response("POST", /\/sets\?exerciseId=/);
        await page.evaluate(() => localStorage.removeItem("restTimerTotal"));
        await (await row.$(".weight-input")).type(String(weight));
        await (await row.$(".reps-input")).type(String(reps));
        await page.evaluate(() => document.activeElement.blur());
        await posted;
        await t.settle();
        return restLength();
    };
    await addSet();
    check("R1 (first side): the one-side rest, 0:45", (await logSide("R1", 20, 10)) === 45);
    check("L1 (second side): my time, 3:00", (await logSide("L1", 20, 10)) === 180);
    await addSet();
    check("L2 first this time: the one-side rest", (await logSide("L2", 20, 9)) === 45);
    check("then R2: my time", (await logSide("R2", 20, 9)) === 180);
    await t.shot("rest-side-02-workout");

    // A two-sided set: always my time
    await t.goToPill(1);
    await page.evaluate(() => localStorage.removeItem("restTimerTotal"));
    await t.logSet(80, 5);
    check("a two-sided set: my time", (await restLength()) === 180);

    // One-side rest off: both sides get my time
    await api("PUT", "/profile/side-rest", { on: false });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#exercise-pills .exercise-pill:nth-child(2)");
    await t.settle();
    await t.goToPill(2);
    await addSet();
    check("off: R3 gets my time", (await logSide("R3", 20, 8)) === 180);
    check("off: L3 gets my time", (await logSide("L3", 20, 8)) === 180);

    // Settings shows it off; the rest timer off hides the card altogether
    await page.evaluate(() => { location.hash = "#/settings/rest"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#side-rest-switch");
    await t.settle();
    let view = await page.evaluate(() => ({
        on: document.getElementById("side-rest-switch").getAttribute("aria-checked"),
        length: !document.getElementById("side-rest-length").hidden
    }));
    check("Settings: One-side rest off, its length hidden", view.on === "false" && !view.length, JSON.stringify(view));
    put = t.response("PUT", /\/profile\/side-rest$/);
    await page.click("#side-rest-switch");
    await put;
    profile = await api("GET", "/profile");
    check("on again: saved, still 0:45", profile.sideRestOn === true && profile.sideRestSeconds === 45, JSON.stringify(profile));
    put = t.response("PUT", /\/profile\/rest-timer$/);
    await page.click("#rest-switch");
    await put;
    check("rest timer off: the one-side card goes too", await page.$eval("#side-rest-settings", e => e.hidden));
    put = t.response("PUT", /\/profile\/rest-timer$/);
    await page.click("#rest-switch");
    await put;
    check("rest timer on: it comes back", await page.$eval("#side-rest-settings", e => !e.hidden));
});
