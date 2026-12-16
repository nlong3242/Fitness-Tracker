/* Nothing of an account stays on the device once its login ends
   (auth.js clearAccountStorage): a login the server turns down while the
   app is open (another device's Log out everywhere), and Log out in
   Settings, each leave only fitness.loggedInBefore, fitness.apiBase and
   the phone's own settings (Block apps and its time, the permissions
   asked: so Block apps stays on and the permissions page isn't shown
   again) of the app's keys (every other fitness.* and restTimer* key
   goes, the set timer, and all of sessionStorage), then open fresh on Log
   in with no route in the URL. */
const { run } = require("./harness.cjs");

run({ prefix: "acctstore", workoutName: "Store Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check } = t;
    const { email } = await t.api("GET", "/auth/me");

    // Keys the app writes while in use, plus ones that only some pages
    // write (the edit page's tidy list, Home's day, the Bodyweight range).
    const fillStorage = () => page.evaluate(() => {
        localStorage.setItem("fitness.liveExercises", JSON.stringify({ workoutId: 1, ids: [1] }));
        localStorage.setItem("fitness.tidyAfterEdit", "[1]");
        localStorage.setItem("fitness.setDrafts", JSON.stringify({ 1: {} }));
        localStorage.setItem("fitness.lastRoute", JSON.stringify({ hash: "#/settings", at: Date.now() }));
        localStorage.setItem("restTimerMySeconds", "90");
        localStorage.setItem("setTimer", JSON.stringify({ sessionId: 1, exerciseId: 1 }));
        localStorage.setItem("fitness.apiBase", "http://127.0.0.1:8080");
        // The phone's own settings
        localStorage.setItem("fitness.blockApps", "1");
        localStorage.setItem("fitness.blockAppsMinutes", "60");
        localStorage.setItem("fitness.permissionsIntroSeen", "1");
        localStorage.setItem("fitness.healthStepsAsked", "1");
        // An account's own, though on the phone: goes
        localStorage.setItem("fitness.videoAccount", "7");
        localStorage.setItem("someone.else", "kept");
        sessionStorage.setItem("fitness.homeDay", "x");
        sessionStorage.setItem("fitness.bodyweightFrom", "settings");
    });
    const storage = () => page.evaluate(() => ({
        local: Object.keys(localStorage).sort(),
        session: Object.keys(sessionStorage),
        hash: location.hash
    }));
    const LEFT = ["fitness.apiBase", "fitness.blockApps", "fitness.blockAppsMinutes", "fitness.healthStepsAsked",
        "fitness.loggedInBefore", "fitness.permissionsIntroSeen", "someone.else"].join();
    // Their values too: Block apps still on, at 60 min.
    const phoneSettings = () => page.evaluate(() => [localStorage.getItem("fitness.blockApps"),
        localStorage.getItem("fitness.blockAppsMinutes")].join());
    const onLogin = () => page.waitForFunction(() => {
        const s = document.getElementById("auth-screen");
        return s && s.dataset.page === "login";
    }, { timeout: 15000 }).then(() => true, () => false);

    // 1. In a workout with a set logged: the started workout, drafts, the
    // rest timer and the route are all in storage.
    await t.startWorkout();
    await t.logSet(60, 5);
    await fillStorage();
    const before = await storage();
    check("in use: the app's keys are there", ["fitness.authToken", "fitness.setDrafts", "fitness.lastRoute",
        "restTimerEndsAt", "fitness.liveExercises"].every(k => before.local.includes(k)), before.local.join());

    // 2. The login ends on another device; this one finds out on its next
    // request (‹ Home loads the overview), wipes and starts again on Log in.
    const ended = await fetch(process.env.API + "/auth/logout-all", {
        method: "POST", headers: { Authorization: `Bearer ${await page.evaluate(() => localStorage.getItem("fitness.authToken"))}` }
    });
    check("(another device: Log out everywhere)", ended.ok, String(ended.status));
    await page.evaluate(() => { window.__beforeReload = true; });
    await page.click("#workout-home-btn");
    check("a refused login reloads the app, on Log in", await onLogin()
        && await t.waitFor(() => !window.__beforeReload));
    const after401 = await storage();
    check("after a refused login: only loggedInBefore, apiBase and the phone's settings are left (and other apps' keys)",
        after401.local.join() === LEFT, after401.local.join());
    check("…Block apps still on, at its time", (await phoneSettings()) === "1,60", await phoneSettings());
    check("…sessionStorage is empty", after401.session.length === 0, after401.session.join());
    check("…and no route in the URL", after401.hash === "", after401.hash);

    // 3. Log in again (the server still has the workout in progress), then
    // Log out in Settings: the same clean slate.
    await page.type("#auth-email", email);
    await page.type("#auth-password", "password123");
    await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded" }), page.click("#auth-submit")]);
    await t.appStarted();
    await fillStorage();
    await t.reloadAt("#/settings");
    await t.tap("#settings-logout-btn");
    await t.tap(".modal-confirm");
    await page.waitForNavigation({ waitUntil: "domcontentloaded" }).catch(() => {});
    check("Log out: on Log in", await onLogin());
    const afterLogout = await storage();
    check("after Log out: only loggedInBefore, apiBase and the phone's settings are left (and other apps' keys)",
        afterLogout.local.join() === LEFT, afterLogout.local.join());
    check("…Block apps still on, at its time", (await phoneSettings()) === "1,60", await phoneSettings());
    check("…sessionStorage is empty", afterLogout.session.length === 0, afterLogout.session.join());
    check("…and no route in the URL", afterLogout.hash === "", afterLogout.hash);
});
