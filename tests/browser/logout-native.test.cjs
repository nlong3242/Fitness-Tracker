/* Logging out mid-workout on the phone leaves nothing behind (Refactor
   Plan 2, S2-02): before the page reloads to the login, the Lock Screen
   card ends (LiveWorkout end), the rest and "still training?" reminders
   are cancelled (Reminders cancel) and apps are unblocked (WorkoutFocus
   unblock). No iPhone here: a stand-in native bridge answers every plugin
   call and records it in localStorage (not a key logging out clears), so the calls made just before
   the reload are still there after it. */
const { run } = require("./harness.cjs");

run({ prefix: "logoutnative", workoutName: "Logout Day", exercises: 1, restSeconds: 60 }, "#/home", async t => {
    const { page, check } = t;

    // config.js asks first, while loading: "no" keeps it on the test backend.
    await page.evaluateOnNewDocument(() => {
        localStorage.setItem("fitness.permissionsIntroSeen", "1");
        let asked = 0;
        const record = (plugin, method, options) => {
            const calls = JSON.parse(localStorage.getItem("__calls") || "[]");
            calls.push({ plugin, method, options: options || null });
            localStorage.setItem("__calls", JSON.stringify(calls));
        };
        window.Capacitor = {
            isNativePlatform: () => asked++ > 0,
            nativePromise: (plugin, method, options) => {
                record(plugin, method, options);
                if (plugin === "LiveWorkout" && method === "show") return Promise.resolve({ shown: true });
                return Promise.resolve({});
            },
            addListener: () => ({ remove() {} })
        };
    });
    const calls = () => page.evaluate(() => JSON.parse(localStorage.getItem("__calls") || "[]"));
    const clearCalls = () => page.evaluate(() => localStorage.removeItem("__calls"));

    await t.reloadAt("#/home");
    await t.startWorkout();
    await t.logSet(80, 5);
    await t.settle();

    await clearCalls();
    await page.evaluate(() => { location.hash = "#/settings"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#settings-logout-btn");
    await clearCalls();
    await page.click("#settings-logout-btn");
    await page.waitForSelector(".modal-confirm");
    await page.click(".modal-confirm");
    await page.waitForSelector("#auth-password", { timeout: 15000 });

    const made = await calls();
    const has = (plugin, method, ok = () => true) => made.some(c => c.plugin === plugin && c.method === method && ok(c.options));
    check("logged out: the Lock Screen card ends", has("LiveWorkout", "end"), JSON.stringify(made));
    check("…the rest and idle reminders are cancelled",
        has("Reminders", "cancel", o => o && o.ids && o.ids.includes("rest") && o.ids.includes("idle")), JSON.stringify(made));
    check("…and apps are unblocked", has("WorkoutFocus", "unblock"), JSON.stringify(made));
    check("…and the login page shows", !!(await page.$("#auth-password")));
});
