/* The Lock Screen card's −15 / +15 (mobile/ios/App/App/LiveCardIntents.swift)
   move the rest while the app is away; back on screen, the rest timer
   takes the move (LiveWorkout.takeRestMove, utils/liveActivity.js) before
   the rest can end on its old time: the ring, the saved rest and the card
   follow. Also as soon as the app says the card changed ("changed"),
   and always before a rest ends. Only the rest it moved (its "from"),
   and a cold start too. No
   iPhone here: a stand-in native bridge answers takeRestMove with what the
   test leaves in window.__restMove (or sessionStorage, over a reload). */
const { run } = require("./harness.cjs");

run({ prefix: "liverest", workoutName: "Rest Card", restSeconds: 60 }, "#/home", async t => {
    const { page, check } = t;

    await page.evaluateOnNewDocument(() => {
        localStorage.setItem("fitness.permissionsIntroSeen", "1");
        let asked = 0;
        window.__card = [];
        window.__taken = 0;
        window.Capacitor = {
            isNativePlatform: () => asked++ > 0,
            nativePromise: (plugin, method, options) => {
                if (plugin !== "LiveWorkout") return Promise.reject(new Error("not in this test"));
                window.__card.push({ method, options });
                if (method === "takeRestMove") {
                    window.__taken++;
                    // Over a reload: once per page load (reloadAt loads twice).
                    const saved = window.__keptTaken ? null : sessionStorage.getItem("restMove");
                    window.__keptTaken = true;
                    const move = window.__restMove || (saved ? JSON.parse(saved) : null);
                    window.__restMove = null;
                    return Promise.resolve(move || {});
                }
                return Promise.resolve(method === "show" ? { shown: true } : {});
            },
            addListener: (plugin, event, fn) => {
                if (plugin === "LiveWorkout" && event === "changed") (window.__changedListeners = window.__changedListeners || []).push(fn);
                return { remove() {} };
            }
        };
        // The phone locking and unlocking (visibilitychange).
        let visibility = "visible";
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
        window.__setVisible = function(on) {
            visibility = on ? "visible" : "hidden";
            document.dispatchEvent(new Event("visibilitychange"));
        };
    });
    await t.reloadAt("#/home");
    await t.startWorkout();

    const endsAt = () => page.evaluate(() => Number(localStorage.getItem("restTimerEndsAt")) || null);
    const ringSeconds = () => page.$eval("#rest-timer-btn .rest-ring-time", el => {
        const [m, s] = el.textContent.split(":").map(Number);
        return el.textContent ? m * 60 + s : null;
    });
    const lastCard = () => page.evaluate(() => (window.__card.filter(c => c.method === "show").pop() || {}).options || null);
    // Away and back, the card having moved the rest meanwhile (or not).
    async function awayAndBack(move) {
        const taken = await page.evaluate(() => window.__taken);
        await page.evaluate(() => window.__setVisible(false));
        await page.evaluate(m => { window.__restMove = m; }, move);
        await page.evaluate(() => window.__setVisible(true));
        await t.waitFor(n => window.__taken > n, taken);
        await t.settle();
    }

    await t.logSet(80, 5);
    const first = await endsAt();
    check("logging a set starts the minute's rest", first !== null && (await ringSeconds()) > 50, await ringSeconds());

    // 1. Not moved: back on screen, the rest is as it was
    await awayAndBack(null);
    check("back on screen, the card is asked once", await page.evaluate(() => window.__taken === 1), await page.evaluate(() => window.__taken));
    check("nothing moved: the rest stays", (await endsAt()) === first);

    // 2. +15 twice on the card
    await awayAndBack({ endsAt: first + 30000, totalMs: 90000, from: first });
    check("+30 on the card: the saved rest moves", (await endsAt()) === first + 30000, (await endsAt()) - first);
    check("its length too", await page.evaluate(() => Number(localStorage.getItem("restTimerTotal")) === 90000));
    const ring = await ringSeconds();
    check("the ring shows it", ring > 75 && ring <= 90, ring);
    check("the card is sent the moved rest", await t.waitFor(e => {
        const c = window.__card.filter(x => x.method === "show").pop();
        return c && c.options.restEndsAt === e;
    }, first + 30000), JSON.stringify(await lastCard()));
    check("asked only after being away, not on every tick",
        await page.evaluate(() => window.__card.filter(c => c.method === "takeRestMove").length === 2));

    // 3. A move of another rest (an older one): ignored
    const now = await endsAt();
    await awayAndBack({ endsAt: now + 60000, totalMs: 150000, from: first - 500000 });
    check("a move of another rest: this one stays", (await endsAt()) === now, (await endsAt()) - now);

    // 4. −15 on the card past the end: the rest is over
    await awayAndBack({ endsAt: Date.now() - 1000, totalMs: 5000, from: now });
    check("taken past its end on the card: the rest ends", await t.waitFor(() =>
        localStorage.getItem("restTimerEndsAt") === null && document.querySelector("#rest-timer-btn .rest-ring-time").textContent === ""));
    check("with Rest's over, as when it runs out", await t.waitFor(() => !!document.getElementById("rest-timer-popup")));
    check("the card is ready", await t.waitFor(() => {
        const c = window.__card.filter(x => x.method === "show").pop();
        return c && c.options.restEndsAt == null;
    }));
    await page.click("#rest-timer-popup");

    // 5. The app says the card changed (a button, or the app coming back),
    // with no visibilitychange (locking the phone doesn't always send one)
    await t.logSet(80, 5);
    const third = await endsAt();
    await page.evaluate(e => {
        window.__restMove = { endsAt: e + 15000, totalMs: 75000, from: e };
        for (const fn of window.__changedListeners || []) fn({});
    }, third);
    check("the card changed: the move is taken straight away, no visibilitychange needed",
        await t.waitFor(e => Number(localStorage.getItem("restTimerEndsAt")) === e + 15000, third), (await endsAt()) - third);

    // 6. A cold start after the old end, with the rest moved past it: still resting, no Rest's over
    await t.logSet(80, 5);
    await page.evaluate(() => {
        const oldEnd = Date.now() - 2000;
        localStorage.setItem("restTimerEndsAt", String(oldEnd));
        sessionStorage.setItem("restMove", JSON.stringify({ endsAt: Date.now() + 40000, totalMs: 100000, from: oldEnd }));
    });
    await t.reloadAt("#/home");
    await t.settle();
    check("a cold start takes the move before the old end can end the rest",
        await page.evaluate(() => Number(localStorage.getItem("restTimerEndsAt")) > Date.now() + 30000));
    check("no Rest's over", !(await page.$("#rest-timer-popup")));

    // 7. A rest about to end asks the card first, even with no sign it changed
    await t.clock.install();
    const now7 = await endsAt();
    await page.evaluate(e => { window.__restMove = { endsAt: e + 30000, totalMs: 130000, from: e }; }, now7);
    const before = await page.evaluate(() => window.__taken);
    await t.clock.tick(now7 - (await t.clock.now()) + 500);
    check("at its end, the card is asked before the rest ends", await t.waitFor(n => window.__taken > n, before));
    check("and its move keeps it going", await t.waitFor(e => Number(localStorage.getItem("restTimerEndsAt")) === e + 30000, now7),
        (await endsAt()) - now7);
    // Nothing should happen: give the rest timer's redraw (every 250-500 ms,
    // real time) the chance to show a pop-up it shouldn't.
    await new Promise(r => setTimeout(r, 600));
    check("no Rest's over on the old time", !(await page.$("#rest-timer-popup")));
});
