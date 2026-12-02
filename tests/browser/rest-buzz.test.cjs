/* The Rest's over pop-up buzzes (components/restTimer.js showPopup,
   utils/haptics.js doneHaptic): in the iPhone app through the Reminders
   plugin's "haptic" (Reminders.swift), in a browser with navigator.vibrate.
   Only when the rest ends with the app open: one that ran out while the
   app was hidden already buzzed as the phone's notification, so its late
   pop-up is quiet. No iPhone here: a stand-in native bridge records the
   calls. */
const { run } = require("./harness.cjs");

run({ prefix: "restbuzz", workoutName: "Buzz Day" }, "#/home", async t => {
    const { page, check } = t;
    const base = page.url().split("#")[0];

    const restEndingIn = async ms => {
        await page.evaluate(ms => {
            localStorage.setItem("restTimerEndsAt", String(Date.now() + ms));
            localStorage.setItem("restTimerTotal", "30000");
        }, ms);
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
    };
    const popup = () => page.waitForSelector("#rest-timer-popup", { timeout: 10000 });

    // A browser: navigator.vibrate, recorded
    await page.evaluateOnNewDocument(() => {
        window.__vibrations = [];
        navigator.vibrate = pattern => { window.__vibrations.push(pattern); return true; };
    });
    await page.goto(base + "#/home", { waitUntil: "domcontentloaded" });
    await restEndingIn(1500);
    await popup();
    let vib = await page.evaluate(() => window.__vibrations);
    check("browser: the pop-up buzzes once", vib.length === 1 && JSON.stringify(vib[0]) === "[40,60,40]", JSON.stringify(vib));

    // Ran out while the app was away: the pop-up still shows, without a buzz
    await restEndingIn(-60 * 1000);
    await popup();
    await t.settle();
    vib = await page.evaluate(() => window.__vibrations);
    check("ran out while away: the pop-up, but no buzz", vib.length === 0, JSON.stringify(vib));

    // The iPhone app: the plugin's haptic, not navigator.vibrate
    await page.evaluateOnNewDocument(() => {
        localStorage.setItem("fitness.permissionsIntroSeen", "1");
        let asked = 0;
        window.__native = [];
        window.Capacitor = {
            // config.js asks first, while loading: "no" keeps it on the test backend.
            isNativePlatform: () => asked++ > 0,
            nativePromise: (plugin, method) => {
                window.__native.push(`${plugin}.${method}`);
                return method === "haptic" ? Promise.resolve({}) : Promise.reject(new Error("not in this test"));
            },
            addListener: () => ({ remove() {} })
        };
    });
    await page.goto(base + "#/home", { waitUntil: "domcontentloaded" });
    await restEndingIn(1500);
    await popup();
    const calls = await page.evaluate(() => ({ native: window.__native.filter(c => c === "Reminders.haptic"), vib: window.__vibrations }));
    check("iPhone app: Reminders.haptic once, no web vibrate", calls.native.length === 1 && calls.vib.length === 0, JSON.stringify(calls));
});
