/* Settings → Timers → Rest timer off (views/settings.js): the length goes,
   the account says off, Settings says "Rest off", and logging a set in a
   workout then starts no rest (components/setInputRow.js). On again brings
   the length back. */
const { run } = require("./harness.cjs");

run({ prefix: "restoff", workoutName: "Rest Off" }, "#/settings/rest", async t => {
    const { page, check, api } = t;
    const accountOn = async () => (await api("GET", "/profile")).restTimerOn;
    const restPut = () => t.response("PUT", /\/profile\/rest-timer$/);

    await page.waitForSelector("#rest-switch");
    await t.settle();
    const before = await page.evaluate(() => ({
        on: document.getElementById("rest-switch").getAttribute("aria-checked"),
        length: !document.getElementById("rest-length").hidden,
        sections: [...document.querySelectorAll(".section-label")].map(l => l.textContent.trim()).join(),
        fits: document.documentElement.scrollWidth <= 390
    }));
    check("on by default, with its length", before.on === "true" && before.length, JSON.stringify(before));
    check("sections: During a workout, Between sets", before.sections === "During a workout,Between sets", before.sections);
    check("fits at 390px", before.fits);
    check("the account says on", (await accountOn()) === true);
    await t.shot("rest-off-01-on");

    // Off
    let put = restPut();
    await page.click("#rest-switch");
    check("off hides the length", await page.$eval("#rest-length", e => e.hidden));
    await put;
    await t.settle();
    check("the account says off", (await accountOn()) === false);
    check("no status once saved", (await page.$eval("#rest-settings-status", e => e.textContent)) === "");
    await t.shot("rest-off-02-off");

    // Settings says so
    await page.click("#rest-back-btn");
    await page.waitForSelector("#settings-rest-btn-sub");
    const sub = await page.$eval("#settings-rest-btn-sub", e => e.textContent);
    check("Settings says Rest off", sub.startsWith("Rest off · "), sub);

    // A logged set starts no rest
    await t.startWorkout();
    await page.click(".exercise-card.active .add-set-btn");
    const created = t.response("POST", /\/sets\?exerciseId=/);
    const row = (await page.$$(".exercise-card.active .set-input-row"))[0];
    await (await row.$(".weight-input")).type("40");
    await (await row.$(".reps-input")).type("5");
    await page.evaluate(() => document.activeElement.blur());
    await created;
    await t.settle();
    check("a logged set starts no rest",
        (await page.$eval("#rest-timer-btn .rest-ring-time", e => e.textContent)) === "");
    check("no ⏱ in the workout's bar", await page.$eval("#rest-timer-btn", b => b.hidden && b.offsetParent === null));
    await t.shot("rest-off-03-workout");

    // On again
    await page.evaluate(() => { location.hash = "#/settings/rest"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#rest-switch");
    check("after a reload it's still off", await page.$eval("#rest-switch", s => s.getAttribute("aria-checked") === "false"));
    await t.settle();
    put = restPut();
    await page.click("#rest-switch");
    await put;
    check("on again shows the length", await page.$eval("#rest-length", e => !e.hidden));
    check("the account says on again", (await accountOn()) === true);

    // Off during a rest: it stops at once, and no "rest over" pop-up later
    await t.clock.install();
    await page.evaluate(() => {
        localStorage.setItem("restTimerEndsAt", String(Date.now() + 30000));
        localStorage.setItem("restTimerTotal", "60000");
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#rest-switch");
    await t.settle();
    put = restPut();
    await page.click("#rest-switch");
    check("off during a rest stops it at once",
        await page.evaluate(() => localStorage.getItem("restTimerEndsAt") === null));
    await put;
    await t.clock.tick(40000);
    await t.settle();
    check("no pop-up when it would have ended", (await page.$(".rest-timer-popup")) === null);
});
