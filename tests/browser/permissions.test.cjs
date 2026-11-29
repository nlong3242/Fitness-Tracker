/* Permissions (views/permissions.js), with the stand-in plugins
   (healthStub.cjs): the iPhone app's first start lists Steps,
   Notifications and Screen Time with Allow all (each of Apple's questions
   in turn) or Not now, and only once; Settings › Permissions shows each
   one's state, Allow for one not asked, Open Settings for one refused;
   starting a workout asks nothing; a browser has no Permissions row. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");

run({ prefix: "perms", workoutName: "Perm Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const calls = () => page.evaluate(() => (window.__healthCalls || []).map(c => c.plugin + "." + c.method));
    const rows = sel => page.$$eval(`${sel} .perm-row`, rs => rs.map(r =>
        r.dataset.key + ":" + (r.querySelector(".perm-state.on") ? "on" : r.matches("[data-ask]") ? "allow" : "settings")).join(","));
    async function reloadAt(hash) {
        if (hash) await page.evaluate(h => { location.hash = h; }, hash);
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await t.settle();
    }

    // A browser: no Permissions row
    await reloadAt("#/settings");
    await page.waitForSelector("#settings-rest-btn");
    check("browser: no Permissions row", !(await page.$("#settings-perm-btn")));

    // 1. First start of the iPhone app: the page, all three not asked
    await installHealthStub(page, { asked: false, permissionsIntro: true,
        focus: { authorized: false, grant: true, notify: "prompt" } });
    await reloadAt("#/home");
    await page.waitForSelector("#permissions-screen .perm-row");
    await t.settle();
    check("first start: Permissions page, three to allow",
        (await rows("#permissions-screen")) === "steps:allow,notify:allow,focus:allow", await rows("#permissions-screen"));
    await t.shot("permissions-01-intro");

    // Allow all: Apple's three questions, then the app
    await page.click("#perm-allow-all");
    await t.waitFor(() => !document.getElementById("permissions-screen"));
    const asked = await calls();
    check("Allow all: steps, notifications, Screen Time asked",
        asked.includes("Health.requestAuthorization") && asked.includes("Reminders.request") && asked.includes("WorkoutFocus.authorize"),
        asked.join(" "));
    check("…and the page closes", !(await page.$("#permissions-screen")));

    // Only once
    await reloadAt("#/home");
    await t.settle();
    check("next start: not again", !(await page.$("#permissions-screen")));

    // 2. Settings › Permissions
    await reloadAt("#/settings");
    await page.waitForSelector("#settings-perm-btn");
    await page.click("#settings-perm-btn");
    await page.waitForSelector("#perm-list .perm-row");
    check("Settings › Permissions: steps asked, the others on",
        (await rows("#perm-list")) === "steps:settings,notify:on,focus:on", await rows("#perm-list"));

    // Notifications refused, Screen Time not asked: Open Settings / Allow
    await installHealthStub(page, { asked: true, focus: { authorized: false, grant: true, notify: "denied" } });
    await reloadAt("#/settings/permissions");
    await page.waitForSelector("#perm-list .perm-row");
    check("refused: Open Settings; not asked: Allow",
        (await rows("#perm-list")) === "steps:settings,notify:settings,focus:allow", await rows("#perm-list"));
    await t.shot("permissions-02-settings");
    await page.click('#perm-list [data-settings="notify"]');
    check("Open Settings opens the app's iPhone Settings", (await page.evaluate(() => window.__openedSettings)) === 1);
    await page.click('#perm-list [data-ask="focus"]');
    await t.waitFor(() => !!document.querySelector('#perm-list [data-key="focus"] .perm-state.on'));
    check("Allow: Screen Time asked, now on", (await calls()).includes("WorkoutFocus.authorize"));

    // 3. Starting a workout asks nothing
    await installHealthStub(page, { asked: true, focus: { authorized: true, notify: "prompt" } });
    await reloadAt("#/home");
    await t.startWorkout();
    await t.settle();
    const atStart = await calls();
    check("Start: no permission asked", !atStart.includes("Reminders.request") && !atStart.includes("WorkoutFocus.authorize")
        && !atStart.includes("Health.requestAuthorization"), atStart.join(" "));
});
