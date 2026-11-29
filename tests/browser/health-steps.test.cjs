/* Home's Steps tile in the iPhone app, from Apple Health (utils/health.js,
   views/home.js loadSteps). The test stands in for the app's native bridge
   (window.Capacitor with nativePromise) once the app has started, so the
   app still talks to the test server: Connect Health until Health has
   been asked, then today's count, the meter, the current streak under it
   and Done at the goal; a week of nothing says so. */
const { run } = require("./harness.cjs");
const { installHealthStub, setStubSteps, lastDays } = require("./healthStub.cjs");

run({ prefix: "health", workoutName: "Step Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    await t.openHome();

    // The stand-in bridge (healthStub.cjs): the last 7 days, today last.
    await installHealthStub(page, { steps: lastDays([3000, 0, 12000, 8000, 6500, 4000, 7421]), asked: false });
    const redraw = async () => {
        await page.click('#bottom-nav [data-tab="workouts"]');
        await page.waitForSelector("#workouts-create-btn");
        await page.click('#bottom-nav [data-tab="home"]');
        await page.waitForSelector("#home-steps-tile");
        await t.settle();
    };
    const tile = () => page.evaluate(() => {
        const shown = id => !document.getElementById(id).hidden;
        const top = document.getElementById("home-steps-tile").getBoundingClientRect();
        return {
            value: document.getElementById("home-steps-value").textContent,
            connect: shown("home-steps-connect"), streak: shown("home-steps-streak"),
            note: shown("home-steps-note") ? document.getElementById("home-steps-note").textContent : null,
            done: shown("home-steps-badge"),
            fill: document.getElementById("home-steps-fill").style.width,
            fillPx: Math.round(document.getElementById("home-steps-fill").getBoundingClientRect().width),
            streakText: document.getElementById("home-steps-streak").getAttribute("aria-label") + " " + document.getElementById("home-steps-streak-num").textContent,
            h: Math.round(top.height)
        };
    });

    // Not asked yet: Connect Health.
    await redraw();
    let s = await tile();
    check("before Health is asked: Connect Health, no streak", s.connect && !s.streak && s.value === "–", JSON.stringify(s));
    check("…the tile keeps its size", s.h === 168, String(s.h));
    check("…the meter empty", s.fillPx === 0, String(s.fillPx));
    await t.shot("health-steps-01-connect");

    await page.click("#home-steps-connect");
    check("Connect: today's count", await t.waitFor(() => document.getElementById("home-steps-value").textContent === "7,421"));
    const asked = await page.evaluate(() => window.__healthCalls.find(c => c.method === "requestAuthorization"));
    check("asked for steps only, read only", asked && asked.plugin === "Health"
        && JSON.stringify(asked.options) === JSON.stringify({ read: ["steps"] }), JSON.stringify(asked));
    const query = await page.evaluate(() => window.__healthCalls.find(c => c.method === "queryAggregated"));
    check("daily sums of steps", query && query.options.dataType === "steps" && query.options.bucket === "day" && query.options.aggregation === "sum");
    check("…from midnight 6 days ago", await page.evaluate(start => {
        const d = new Date(start), now = new Date();
        const want = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
        return d.getTime() === want.getTime();
    }, query.options.startDate));
    s = await tile();
    check("the streak, no Connect", s.streak && !s.connect && !s.note, JSON.stringify(s));
    check("the meter at 74%", s.fill === "74%", s.fill);
    check("yesterday under the goal: 0, No streak yet", s.streakText === "No streak yet 0", s.streakText);
    check("under the goal: no Done", !s.done);
    await t.shot("health-steps-02-counts");

    // Asked before: straight to the counts; at the goal, Done.
    await setStubSteps(page, lastDays([3000, 0, 12000, 8000, 6500, 4000, 10250]));
    await page.evaluate(() => { window.__healthCalls = []; });
    await redraw();
    s = await tile();
    check("asked before: no Connect, the counts", !s.connect && s.value === "10,250"
        && await page.evaluate(() => !window.__healthCalls.some(c => c.method === "requestAuthorization")), JSON.stringify(s));
    check("at the goal: Done, the meter full", s.done && s.fill === "100%", JSON.stringify(s));
    check("…and a 1 day streak", s.streakText === "1-day streak 1", s.streakText);
    const again = await page.evaluate(() => window.__healthCalls.filter(c => c.method === "queryAggregated"));
    check("…the days before today kept for the session: only today read again", again.length >= 1 && again.every(c => {
        const d = new Date(c.options.startDate), now = new Date();
        return d.getTime() === new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    }), JSON.stringify(again.map(c => c.options.startDate)));

    // A week of nothing (or reading refused, which iOS shows the same way).
    // Reloaded: the days already read are kept until then. The stub stays.
    await setStubSteps(page, {});
    await t.openHome();
    await page.waitForFunction(() => document.getElementById("home-steps-value").textContent !== "–");
    await t.settle();
    s = await tile();
    check("nothing from Health: 0 and a note", s.value === "0" && s.note === "None from Apple Health", JSON.stringify(s));
    check("…the tile keeps its size", s.h === 168, String(s.h));
    await t.shot("health-steps-03-none");
});
