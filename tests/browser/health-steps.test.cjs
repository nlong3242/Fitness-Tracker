/* Home's Steps tile in the iPhone app, from Apple Health (utils/health.js,
   views/home.js loadSteps). The test stands in for the app's native bridge
   (window.Capacitor with nativePromise) once the app has started, so the
   app still talks to the test server: Connect Health until Health has
   been asked, then today's count, the meter, a bar a day for the last 7
   days (today last) and Done at the goal; a week of nothing says so. */
const { run } = require("./harness.cjs");

run({ prefix: "health", workoutName: "Step Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    await t.openHome();

    // The stand-in bridge: answers like @capgo/capacitor-health on iOS,
    // from window.__steps (the last 7 days' totals, today last).
    await page.evaluate(() => {
        try { localStorage.removeItem("fitness.healthStepsAsked"); } catch (e) {}
        window.__calls = [];
        window.__steps = [3000, 0, 12000, 8000, 6500, 4000, 7421];
        window.Capacitor = {
            isNativePlatform: () => true,
            nativePromise: async (plugin, method, options) => {
                window.__calls.push({ plugin, method, options });
                if (method === "requestAuthorization") return { readAuthorized: ["steps"], readDenied: [], writeAuthorized: [], writeDenied: [] };
                if (method === "queryAggregated") {
                    const start = new Date(options.startDate);
                    const samples = [];
                    window.__steps.forEach((n, i) => {
                        if (!n) return;   // like HealthKit: a day with none isn't listed
                        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
                        samples.push({ startDate: d.toISOString(), endDate: new Date(d.getTime() + 86400000).toISOString(), value: n, unit: "count" });
                    });
                    return { samples };
                }
                throw new Error("unexpected " + method);
            }
        };
    });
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
            connect: shown("home-steps-connect"), chart: shown("home-steps-chart"),
            note: shown("home-steps-note") ? document.getElementById("home-steps-note").textContent : null,
            done: shown("home-steps-badge"),
            fill: document.getElementById("home-steps-fill").style.width,
            fillPx: Math.round(document.getElementById("home-steps-fill").getBoundingClientRect().width),
            bars: [...document.querySelectorAll("#home-steps-chart .home-steps-bar")].map(b => parseFloat(b.style.height) || 0),
            h: Math.round(top.height)
        };
    });

    // Not asked yet: Connect Health.
    await redraw();
    let s = await tile();
    check("before Health is asked: Connect Health, no chart", s.connect && !s.chart && s.value === "–", JSON.stringify(s));
    check("…the tile keeps its size", s.h === 168, String(s.h));
    check("…the meter empty", s.fillPx === 0, String(s.fillPx));
    await t.shot("health-steps-01-connect");

    await page.click("#home-steps-connect");
    check("Connect: today's count", await t.waitFor(() => document.getElementById("home-steps-value").textContent === "7,421"));
    const asked = await page.evaluate(() => window.__calls.find(c => c.method === "requestAuthorization"));
    check("asked for steps only, read only", asked && asked.plugin === "Health"
        && JSON.stringify(asked.options) === JSON.stringify({ read: ["steps"] }), JSON.stringify(asked));
    const query = await page.evaluate(() => window.__calls.find(c => c.method === "queryAggregated"));
    check("daily sums of steps", query && query.options.dataType === "steps" && query.options.bucket === "day" && query.options.aggregation === "sum");
    check("…from midnight 6 days ago", await page.evaluate(start => {
        const d = new Date(start), now = new Date();
        const want = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
        return d.getTime() === want.getTime();
    }, query.options.startDate));
    s = await tile();
    check("the chart, no Connect", s.chart && !s.connect && !s.note, JSON.stringify(s));
    check("the meter at 74%", s.fill === "74%", s.fill);
    check("a bar a day, a day with none flat, the tallest the 12,000", s.bars.length === 7 && s.bars[1] === 0
        && s.bars[2] === Math.max(...s.bars) && s.bars[6] > 0, JSON.stringify(s.bars));
    check("under the goal: no Done", !s.done);
    await t.shot("health-steps-02-counts");

    // Asked before: straight to the counts; at the goal, Done.
    await page.evaluate(() => { window.__steps = [3000, 0, 12000, 8000, 6500, 4000, 10250]; window.__calls = []; });
    await redraw();
    s = await tile();
    check("asked before: no Connect, the counts", !s.connect && s.value === "10,250"
        && await page.evaluate(() => !window.__calls.some(c => c.method === "requestAuthorization")), JSON.stringify(s));
    check("at the goal: Done, the meter full", s.done && s.fill === "100%", JSON.stringify(s));

    // A week of nothing (or reading refused, which iOS shows the same way).
    await page.evaluate(() => { window.__steps = [0, 0, 0, 0, 0, 0, 0]; });
    await redraw();
    s = await tile();
    check("nothing from Health: 0 and a note", s.value === "0" && s.note === "None from Apple Health", JSON.stringify(s));
    check("…the tile keeps its size", s.h === 168, String(s.h));
    await t.shot("health-steps-03-none");
});
