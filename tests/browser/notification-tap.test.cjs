/* Tapping the phone's notification (utils/reminders.js onReminderTapped,
   fed by mobile/ios/App/App/Reminders.swift's "tapped" event): "Rest's
   over" and "Still training?" go back into the workout in progress on the
   exercise logged last (components/resumeWorkout.js returnToWorkout), even
   when the tap is what started the app; already in the workout, or "Apps
   unblocked": it only opens. No iPhone here: a stand-in native bridge
   takes the listener and the test fires it as the plugin would. */
const { run } = require("./harness.cjs");

run({ prefix: "notiftap", workoutName: "Tap Day", exercises: 3 }, "#/home", async t => {
    const { page, check, workout } = t;
    const [first, second, third] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const base = page.url().split("#")[0];

    /* A pretend iPhone app. config.js asks first, while loading, to pick the
       server: "no" there keeps this on the test backend; "yes" after.
       Native calls fail (as on a build without that plugin); the "tapped"
       listener is kept, and a tap made before the page listens (a cold
       start) is handed over when it does, as Capacitor does. */
    await page.evaluateOnNewDocument(() => {
        // Its first-start permissions screen was seen already.
        localStorage.setItem("fitness.permissionsIntroSeen", "1");
        let asked = 0;
        let listener = null;
        window.__tap = function(id) { if (listener) listener({ id }); else window.__pendingTap = id; };
        window.Capacitor = {
            isNativePlatform: () => asked++ > 0,
            nativePromise: () => Promise.reject(new Error("not in this test")),
            addListener: function(plugin, event, cb) {
                if (plugin === "Reminders" && event === "tapped") {
                    listener = cb;
                    window.__listening = true;
                    const pending = window.__pendingTap || sessionStorage.getItem("pendingTap");
                    sessionStorage.removeItem("pendingTap");
                    if (pending) setTimeout(() => cb({ id: pending }), 0);
                }
                return { remove() {} };
            }
        };
    });
    const showing = async () => {
        await page.waitForSelector(".exercise-pill.active");
        await t.settle();
        return page.$eval(".exercise-pill.active", p => p.getAttribute("aria-label"));
    };
    const reloadOn = async hash => {
        await page.goto(base + hash, { waitUntil: "domcontentloaded" });
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await page.waitForFunction(() => window.__listening === true);
        await t.settle();
    };

    const s = await t.api("POST", `/workouts/${workout.id}/sessions`, { startedAt: new Date().toISOString() });
    for (const ex of [first, third, second]) {
        await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex.id}`, { weight: 50, reps: 5 });
    }

    // App open on Home; "Rest's over" tapped
    await reloadOn("#/home");
    await page.evaluate(() => window.__tap("rest"));
    check("Rest's over, tapped on Home: into the workout, on the exercise logged last", (await showing()) === second.name, await showing());

    // Already in the workout, on another exercise: it stays there
    await page.click(".exercise-pill:nth-child(1)");
    await t.settle();
    await page.evaluate(() => window.__tap("rest"));
    await t.settle();
    check("in the workout: stays on the exercise you moved to", (await showing()) === first.name, await showing());

    // "Still training?" tapped on the calendar
    await page.click("#workout-home-btn");
    await page.waitForSelector("#home-greeting");
    await page.click('#bottom-nav [data-tab="calendar"]');
    await t.settle();
    await page.evaluate(() => window.__tap("idle"));
    check("Still training?, tapped elsewhere: the same", (await showing()) === second.name, await showing());

    // "Apps unblocked": only opens the app
    await page.click("#workout-home-btn");
    await page.waitForSelector("#home-greeting");
    await t.settle();
    await page.evaluate(() => window.__tap("focus-end"));
    await t.settle();
    check("Apps unblocked: stays on Home", await page.evaluate(() => !!document.getElementById("home-greeting")));

    // A tap that starts the app (closed on Home): the page comes back, then into the workout
    await page.evaluate(() => sessionStorage.setItem("pendingTap", "rest"));
    await reloadOn("#/home");
    check("a tap that opened the app: into the workout, on the exercise logged last", (await showing()) === second.name, await showing());
});
