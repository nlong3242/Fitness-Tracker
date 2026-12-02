/* Block apps during workouts (utils/focus.js, views/blockApps.js), with a
   stand-in for the iPhone app's WorkoutFocus plugin (healthStub.cjs focus):
   Settings shows the row only where the plugin answers; turning it on asks
   for Screen Time permission and opens Apple's picker when no apps are
   picked; apps are blocked from Start until Discard (or Finish), never
   with no workout in progress, and a block left behind is lifted when the
   app opens. A refused permission leaves it off. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");

run({ prefix: "blockapps", workoutName: "Focus Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const focus = () => page.evaluate(() => window.__focusStub && { ...window.__focusStub });
    const calls = () => page.evaluate(() => window.__healthCalls.filter(c => c.plugin === "WorkoutFocus").map(c => c.method));

    // 0. Without the plugin (a browser, an older build): no row
    await page.evaluate(() => { location.hash = "#/settings"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#settings-rest-btn");
    await t.settle();
    check("no plugin: no Block apps row", (await page.$("#settings-focus-btn")) === null);

    // 1. With it: the row says Off
    await installHealthStub(page, { focus: { authorized: false, allowedCount: 0, grant: true } });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await t.waitFor(() => { const r = document.getElementById("settings-focus-btn"); return r && !r.hidden; });
    check("Block apps row: Off", (await page.$eval("#settings-focus-btn-sub", e => e.textContent)) === "Off",
        await page.$eval("#settings-focus-btn-sub", e => e.textContent));
    check("…and nothing blocked with no workout", !(await focus()).blocking);

    // 2. Turning it on: permission, then the picker (no apps yet), then on.
    // Settings fills in its rows after it draws; tap once they stop moving.
    await t.settle();
    await page.click("#settings-focus-btn");
    await page.waitForSelector("#focus-switch");
    await t.waitFor(() => document.getElementById("focus-apps-sub").textContent !== "…");
    check("page: off, no apps allowed", (await page.$eval("#focus-switch", e => e.getAttribute("aria-checked"))) === "false"
        && (await page.$eval("#focus-apps-sub", e => e.textContent)) === "no apps allowed (up to 5)");
    await page.click("#focus-switch");
    await t.waitFor(() => document.getElementById("focus-switch").getAttribute("aria-checked") === "true");
    await t.settle();
    const asked = await calls();
    check("on: asked permission, then the picker",
        asked.indexOf("authorize") >= 0 && asked.indexOf("pickAllowedApps") > asked.indexOf("authorize"), asked.join(", "));
    check("…3 apps allowed (up to 5)", (await page.$eval("#focus-apps-sub", e => e.textContent)) === "3 apps allowed (up to 5)");
    check("…still nothing blocked (no workout)", !(await focus()).blocking);
    await t.shot("block-apps-01-on");

    // 3. Start: blocked
    await t.startWorkout();
    await t.settle();
    check("Start: apps blocked", (await focus()).blocking === true);

    // 4. A reload mid-workout keeps it
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector(".exercise-card.active");
    await t.settle();
    check("reload mid-workout: still blocked", (await focus()).blocking === true);

    // 5. Discard: unblocked
    await page.click(".workout-title-row .more-btn");
    await page.click(".action-menu-item.danger:last-child");
    await page.waitForSelector(".modal-confirm");
    await page.click(".modal-confirm");
    await t.settle();
    check("Discard: apps unblocked", (await focus()).blocking === false);

    // 6. A block left behind (the app killed mid-workout, the workout gone):
    //    lifted when the app opens
    await page.evaluate(() => {
        const saved = JSON.parse(sessionStorage.getItem("__healthStub"));
        saved.focus.blocking = true;
        sessionStorage.setItem("__healthStub", JSON.stringify(saved));
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await t.settle();
    check("opening with no workout: a leftover block lifted", (await focus()).blocking === false);

    // 7. Turned off mid-workout: unblocked at once
    await t.startWorkout();
    await t.settle();
    check("started again: blocked", (await focus()).blocking === true);
    await page.evaluate(() => { location.hash = "#/settings/focus"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector('#focus-switch[aria-checked="true"]');
    await page.click("#focus-switch");
    await t.waitFor(() => document.getElementById("focus-switch").getAttribute("aria-checked") === "false");
    await t.settle();
    check("switched off mid-workout: unblocked", (await focus()).blocking === false);

    // 8. Permission refused: stays off, says why
    await installHealthStub(page, { focus: { authorized: false, allowedCount: 0, grant: false } });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#focus-switch");
    await t.waitFor(() => document.getElementById("focus-apps-sub").textContent !== "…");
    await page.click("#focus-switch");
    await t.waitFor(() => document.getElementById("focus-status").textContent !== "");
    check("refused: stays off", (await page.$eval("#focus-switch", e => e.getAttribute("aria-checked"))) === "false");
    check("…and says permission is needed", /permission is needed/.test(await page.$eval("#focus-status", e => e.textContent)));
    check("…no picker", !(await calls()).includes("pickAllowedApps"));
});
