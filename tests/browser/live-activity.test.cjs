/* The Lock Screen card for the workout in progress (utils/liveActivity.js,
   sent to mobile/ios/App/App/LiveWorkout.swift as the "LiveWorkout"
   plugin): what the live page sends as it changes (exercise, set up next,
   last time's numbers, the rest), that it goes when the workout does, and
   that tapping it (the plugin's "open" event, a cold start included) opens
   the workout on its exercise. No iPhone here: a stand-in native bridge
   records the calls and fires the event as the plugin would. */
const { run } = require("./harness.cjs");

run({ prefix: "liveact", workoutName: "Card Day", exercises: 2, restSeconds: 60 }, "#/home", async t => {
    const { page, check, workout } = t;
    const [bench, arnold] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    // Last time: three sets of Bench, so its rows and hints are there.
    await t.finishedSession(workout.id, [[bench, { weight: 80, reps: 5 }], [bench, { weight: 80, reps: 5 }],
        [bench, { weight: 82.5, reps: 4 }]]);

    /* A pretend iPhone app (config.js asks first, while loading: "no" keeps
       it on the test backend). LiveWorkout calls are recorded in
       window.__card; others fail, as in a build without them. A tap made
       before the page listens (cold start) is handed over when it does. */
    await page.evaluateOnNewDocument(() => {
        localStorage.setItem("fitness.permissionsIntroSeen", "1");
        let asked = 0;
        let listener = null;
        window.__card = [];
        window.__open = function(id) { if (listener) listener({ exerciseId: id }); };
        window.Capacitor = {
            isNativePlatform: () => asked++ > 0,
            nativePromise: (plugin, method, options) => {
                if (plugin !== "LiveWorkout") return Promise.reject(new Error("not in this test"));
                window.__card.push({ method, options });
                return Promise.resolve(method === "show" ? { shown: true } : {});
            },
            addListener: function(plugin, event, cb) {
                if (plugin === "LiveWorkout" && event === "open") {
                    listener = cb;
                    window.__listening = true;
                    const pending = sessionStorage.getItem("pendingOpen");
                    sessionStorage.removeItem("pendingOpen");
                    if (pending) setTimeout(() => cb({ exerciseId: Number(pending) }), 0);
                }
                return { remove() {} };
            }
        };
    });
    const reloadOn = async hash => {
        await t.reloadAt(hash);
        await page.waitForFunction(() => window.__listening === true);
        await t.settle();
    };
    const calls = () => page.evaluate(() => window.__card);
    const shows = async () => (await calls()).filter(c => c.method === "show").map(c => c.options);
    const lastShow = async () => (await shows()).pop() || null;
    // Waits for a card that passes ok (its source: it runs in the page).
    const cardWhere = ok => t.waitFor(new Function("c", `
        const s = window.__card.filter(x => x.method === "show").pop();
        return !!s && (${ok})(s.options);`));
    const forget = () => page.evaluate(() => { window.__card = []; });

    await reloadOn("#/home");
    const atStart = await calls();
    check("no workout in progress: any card left from before goes, nothing is shown",
        atStart.some(c => c.method === "end") && !atStart.some(c => c.method === "show"), JSON.stringify(atStart));

    // 1. Started: Bench, set 1 of 3 up next, last time's numbers
    await forget();
    await t.startWorkout();
    await cardWhere(`c => c.setLabel === "1"`);
    let card = await lastShow();
    check("started: the workout and its exercise",
        card && card.workoutId === workout.id && card.workoutName === "Card Day" && card.exerciseId === bench.id
        && card.exerciseName === bench.name && card.exerciseNumber === 1 && card.exerciseCount === 2, JSON.stringify(card));
    check("set 1 of 3 up next, none logged", card.setLabel === "1" && card.setsDone === 0 && card.setCount === 3, JSON.stringify(card));
    check("its target is last time's first set", card.target === "80 kg × 5", card.target);
    check("not resting", card.restEndsAt == null && card.restStartedAt == null, JSON.stringify(card));
    // The server's address and a key for this card (POST /live-card), so it
    // can show Log set at the rest's end with the phone locked.
    check("the card gets the server's address and a key for it", await cardWhere(`c => !!c.server && /^[A-Za-z0-9_-]{43}$/.test(c.server.key)`),
        JSON.stringify((await lastShow() || {}).server));
    const server = (await lastShow()).server;
    // The page's own API address (here :8080, which the tests redirect).
    check("the address is the app's server, as the page calls it", ["http://", "https://"].some(p => server.base.startsWith(p)), server.base);
    check("the key is kept for the workout", await page.evaluate(k => JSON.parse(localStorage.getItem("fitness.liveCardKey")).key === k, server.key));
    check("one card before the key and one with it at most, not one per change", (await shows()).length <= 2, (await shows()).length);

    // 2. A set logged: rest starts, set 2 next
    await forget();
    const row = (await page.$$(".exercise-card.active .set-input-row"))[0];
    const posted = page.waitForResponse(r => r.request().method() === "POST" && /\/sets\?exerciseId=/.test(r.url()));
    await (await row.$(".weight-input")).type("80");
    await (await row.$(".reps-input")).type("5");
    const loggedAt = await page.evaluate(() => { document.activeElement.blur(); return Date.now(); });
    await posted;
    check("logged: set 2 of 3 next, resting", await cardWhere(`c => c.setLabel === "2" && c.restEndsAt != null`));
    card = await lastShow();
    check("one logged", card.setsDone === 1 && card.setCount === 3, JSON.stringify(card));
    check("its target is last time's second set", card.target === "80 kg × 5", card.target);
    check("rest ends a minute after logging", Math.abs(card.restEndsAt - (loggedAt + 60000)) < 3000, card.restEndsAt - loggedAt);
    check("and started then", card.restEndsAt - card.restStartedAt === 60000, card.restEndsAt - card.restStartedAt);
    const sent = (await shows()).map(c => JSON.stringify(c));
    check("no card sent twice the same", sent.every((s, i) => i === 0 || s !== sent[i - 1]), sent.length);

    // 3. The next exercise: its card, still resting
    await t.goToPill(2);
    check("Next exercise: the card follows", await cardWhere(`c => c.exerciseNumber === 2`));
    card = await lastShow();
    check("exercise 2 of 2, with no sets yet: nothing up next", card.exerciseId === arnold.id && card.setCount === 0
        && card.setLabel === null && card.target === null, JSON.stringify(card));
    check("still resting", card.restEndsAt != null, JSON.stringify(card));

    // 4. Home, then the card tapped: back into the workout on its exercise
    await page.click("#workout-home-btn");
    await page.waitForSelector("#home-greeting");
    await t.settle();
    check("Home: the card stays", !(await calls()).some(c => c.method === "end"));
    await page.evaluate(id => window.__open(id), bench.id);
    check("the card tapped from Home: the workout on Bench", (await t.activePill()) === bench.name, await t.activePill());
    check("on the page for it", await page.evaluate(id => location.hash === `#/live?exercise=${id}`, bench.id));

    // 5. Already showing that exercise: the page isn't rebuilt
    await page.evaluate(() => document.querySelector(".exercise-card.active").dataset.mark = "kept");
    await page.evaluate(id => window.__open(id), bench.id);
    await t.settle();
    check("tapped while on that exercise: it stays as it is",
        await page.evaluate(() => document.querySelector(".exercise-card.active").dataset.mark === "kept"));

    // 6. Rest stopped: the card is ready, with no rest
    await forget();
    await page.click("#rest-timer-btn");
    await page.click(".rest-timer-stop");
    await page.mouse.click(195, 150); // closes the panel
    check("rest stopped: the card's rest goes", await cardWhere(`c => c.restEndsAt == null`));

    // 7. A tap that opens the app (closed on Home): into the workout
    await page.click("#workout-home-btn");
    await page.waitForSelector("#home-greeting");
    await page.evaluate(id => sessionStorage.setItem("pendingOpen", String(id)), arnold.id);
    await reloadOn("#/home");
    check("a tap that started the app: the workout, on the card's exercise",
        (await t.activePill()) === arnold.name, await t.activePill());

    check("after a restart, the same key: not asked for again",
        await cardWhere(`c => c.server && c.server.key === ${JSON.stringify(server.key)}`), JSON.stringify((await lastShow() || {}).server));

    // 8. Discarded: the card goes
    await forget();
    await page.click('[aria-label="Workout options"]');
    await page.waitForSelector(".action-menu-item");
    await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent === "Discard workout").click());
    await page.waitForSelector(".modal-confirm");
    await page.click(".modal-confirm");
    check("discarded: the card goes", await t.waitFor(() => window.__card.some(c => c.method === "end")));
    check("and its key", await t.waitFor(() => localStorage.getItem("fitness.liveCardKey") === null));
    await page.evaluate(id => window.__open(id), bench.id);
    await t.settle();
    check("a tap on an old card with no workout in progress: no workout opens",
        !(await page.evaluate(() => location.hash.startsWith("#/live"))), await page.evaluate(() => location.hash));
});
