/* The Lock Screen card's « / » (mobile/ios/App/App/LiveCardIntents.swift):
   the card carries every exercise's set and target (utils/liveActivity.js),
   so it can show them while the app is away; back on screen (or at a cold
   start), the live page goes to the exercise the card was left on
   (LiveWorkout.takeBrowsed); on any other page it stays there. No iPhone
   here: a stand-in native bridge records the card and answers takeBrowsed
   with what the test leaves in window.__browsed (or sessionStorage, over a
   reload). */
const { run } = require("./harness.cjs");

run({ prefix: "livebrowse", workoutName: "Browse Day", exercises: 3 }, "#/home", async t => {
    const { page, check, workout } = t;
    const [bench, arnold, dip] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    await t.finishedSession(workout.id, [[bench, { weight: 80, reps: 5 }], [bench, { weight: 80, reps: 5 }],
        [arnold, { weight: 14, reps: 10 }]]);

    await page.evaluateOnNewDocument(() => {
        localStorage.setItem("fitness.permissionsIntroSeen", "1");
        let asked = 0;
        window.__card = [];
        window.__browsed = null;
        window.Capacitor = {
            isNativePlatform: () => asked++ > 0,
            nativePromise: (plugin, method, options) => {
                if (plugin !== "LiveWorkout") return Promise.reject(new Error("not in this test"));
                window.__card.push({ method, options });
                if (method === "takeBrowsed") {
                    // Over a reload: once per page load (reloadAt loads twice).
                    const kept = window.__keptTaken ? null : Number(sessionStorage.getItem("browsed")) || null;
                    window.__keptTaken = true;
                    const id = window.__browsed || kept;
                    window.__browsed = null;
                    return Promise.resolve(id ? { exerciseId: id } : {});
                }
                return Promise.resolve(method === "show" ? { shown: true } : {});
            },
            addListener: () => ({ remove() {} })
        };
        let visibility = "visible";
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
        window.__setVisible = function(on) {
            visibility = on ? "visible" : "hidden";
            document.dispatchEvent(new Event("visibilitychange"));
        };
    });
    const lastShow = () => page.evaluate(() => (window.__card.filter(c => c.method === "show").pop() || {}).options || null);
    async function awayAndBack(browsedTo) {
        await page.evaluate(() => window.__setVisible(false));
        await page.evaluate(id => { window.__browsed = id; }, browsedTo);
        await page.evaluate(() => window.__setVisible(true));
        await t.settle();
    }

    await t.reloadAt("#/home");
    await t.startWorkout();
    await t.waitFor(() => window.__card.some(c => c.method === "show"));
    await t.settle();
    let card = await lastShow();
    const list = card && card.exercises;
    check("the card carries every exercise, in order", Array.isArray(list) && list.map(e => e.id).join() === [bench, arnold, dip].map(e => e.id).join(),
        JSON.stringify(list));
    check("each with its name, set up next and target", JSON.stringify(list[0]) === JSON.stringify(
        { id: bench.id, name: bench.name, setLabel: "1", setsDone: 0, setCount: 2, target: "80 kg × 5" }), JSON.stringify(list[0]));
    check("another exercise's from its own rows", list[1].setLabel === "1" && list[1].setCount === 1 && list[1].target === "14 kg × 10",
        JSON.stringify(list[1]));
    check("one never done: no sets, no target", list[2].setCount === 0 && list[2].setLabel === null && list[2].target === null,
        JSON.stringify(list[2]));

    // A set logged on Bench: the list follows
    const row = (await page.$$(".exercise-card.active .set-input-row"))[0];
    await (await row.$(".weight-input")).type("80");
    await (await row.$(".reps-input")).type("5");
    await page.evaluate(() => document.activeElement.blur());
    check("a set logged: the list says so", await t.waitFor(id => {
        const c = window.__card.filter(x => x.method === "show").pop();
        const e = c && c.options.exercises.find(x => x.id === id);
        return e && e.setLabel === "2" && e.setsDone === 1;
    }, bench.id));

    // 1. Away, the card's » twice: back on the live page, it shows Dip
    await awayAndBack(dip.id);
    check("back on screen: the live page goes to the exercise the card was left on",
        (await t.activePill()) === dip.name, await t.activePill());
    check("and the card follows the page", await t.waitFor(id => {
        const c = window.__card.filter(x => x.method === "show").pop();
        return c && c.options.exerciseId === id && c.options.exerciseNumber === 3;
    }, dip.id));

    // 2. Not browsed: the page stays
    await awayAndBack(null);
    check("not browsed: the page stays", (await t.activePill()) === dip.name, await t.activePill());

    // 3. Away from the live page (Home): it stays Home
    await page.click("#workout-home-btn");
    await page.waitForSelector("#home-greeting");
    await t.settle();
    await awayAndBack(arnold.id);
    check("on Home: it stays Home", await page.evaluate(() => !!document.getElementById("home-greeting") && !location.hash.startsWith("#/live")),
        await page.evaluate(() => location.hash));

    // 4. A cold start on the live page, after browsing to Arnold
    await page.evaluate(id => sessionStorage.setItem("browsed", String(id)), arnold.id);
    await t.reloadAt(`#/live?exercise=${bench.id}`);
    await page.waitForFunction(() => window.__card.some(c => c.method === "takeBrowsed"));
    check("a cold start on the live page: it goes to the card's exercise",
        await t.waitFor(n => { const p = document.querySelector(".exercise-pill.active"); return p && p.getAttribute("aria-label") === n; }, arnold.name),
        await t.activePill());
});
