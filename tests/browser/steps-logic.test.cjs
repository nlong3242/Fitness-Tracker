/* utils/steps.js, run in the page: the goal on a day (goalOn), streaks,
   the This week card's figures (weekSoFar), a range's figures
   (rangeSummary), weekly averages across a month end and a clock change,
   reading days from Health (dailySteps: a year in one call, days kept for
   the session, today read again, a clock change) and the goal history
   (loadStepGoals: falls back to 10,000 when the server has none). The
   pure parts use fixed dates (todayIso passed in); reading uses the
   health stub (healthStub.cjs). */
const { run } = require("./harness.cjs");
const { installHealthStub, setStubSteps } = require("./healthStub.cjs");

run({ prefix: "stepslogic", workoutName: "Steps Logic", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    await t.openHome();
    const S = (fn, ...args) => page.evaluate(async (src, args) => {
        const steps = await import(new URL("src/utils/steps.js", location.href).href);
        return new Function("S", "args", "return (" + src + ")(S, ...args)")(steps, args);
    }, fn.toString(), args);
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    // --- goalOn ---
    const goals = [{ from: "2026-03-01", steps: 8000 }, { from: "2026-05-10", steps: 12000 }];
    const g = await S((S, goals) => ["2026-02-28", "2026-03-01", "2026-05-09", "2026-05-10", "2026-11-30"]
        .map(d => S.goalOn(d, goals)).concat([S.goalOn("2026-06-01", []), S.goalOn("2026-06-01", undefined)]), goals);
    check("goalOn: 10,000 before any change, each change from its day on, none = 10,000",
        eq(g, [10000, 8000, 8000, 12000, 12000, 10000, 10000]), JSON.stringify(g));

    // --- streaks (today 2026-06-15, a Monday) ---
    // A run of days from `from`, `n` days of `steps` each.
    const days = (from, list) => S((S, from, list) => list.map((steps, i) => ({ date: S.addDays(from, i), steps })), from, list);
    let r = await S((S, d) => S.streaks(d, [], "2026-06-15"),
        await days("2026-06-10", [500, 4000, 12000, 11000, 10000, 3000]));
    check("streak: today not yet reached keeps yesterday's run", eq(r, { current: 3, best: 3, bestEndedOn: "2026-06-14", todayDone: false }), JSON.stringify(r));
    r = await S((S, d) => S.streaks(d, [], "2026-06-15"),
        await days("2026-06-10", [500, 4000, 12000, 11000, 10000, 10400]));
    check("…today reached counts", eq(r, { current: 4, best: 4, bestEndedOn: "2026-06-15", todayDone: true }), JSON.stringify(r));
    r = await S((S, d) => S.streaks(d, [], "2026-06-15"),
        await days("2026-06-09", [10000, 12000, 11000, 0, 10000, 3000, 2000]));
    check("…a 0 day breaks it (best the earlier run)", eq(r, { current: 0, best: 3, bestEndedOn: "2026-06-11", todayDone: false }), JSON.stringify(r));
    r = await S((S, d) => S.streaks(d, [], "2026-06-15"),
        await days("2026-06-11", [10000, 9999, 12000, 11000, 2000]));
    check("…a day just under breaks it", r.current === 2 && r.best === 2, JSON.stringify(r));
    r = await S((S, d) => S.streaks(d.filter(x => x.date !== "2026-06-12"), [], "2026-06-15"),
        await days("2026-06-10", [12000, 12000, 12000, 12000, 12000, 0]));
    check("…a day missing from the list breaks it", r.current === 2 && r.best === 2, JSON.stringify(r));

    const raised = [{ from: "2026-06-13", steps: 15000 }];
    r = await S((S, d, goals) => S.streaks(d, goals, "2026-06-15"),
        await days("2026-06-10", [11000, 10500, 10000, 15500, 16000, 1000]), raised);
    check("…goal raised mid-run: the days before keep their goal, the run goes on",
        eq(r, { current: 5, best: 5, bestEndedOn: "2026-06-14", todayDone: false }), JSON.stringify(r));
    r = await S((S, d, goals) => S.streaks(d, goals, "2026-06-15"),
        await days("2026-06-10", [11000, 10500, 10000, 12000, 16000, 1000]), raised);
    check("…under the raised goal after the change breaks it", r.current === 1 && r.best === 3, JSON.stringify(r));
    r = await S((S, d) => S.streaks(d, [{ from: "2026-06-15", steps: 20000 }], "2026-06-15"),
        await days("2026-06-12", [10000, 10000, 10000, 12000]));
    check("…goal raised today: yesterday's run kept, today not done", r.current === 3 && !r.todayDone, JSON.stringify(r));
    r = await S((S, d) => S.streaks(d, [{ from: "2026-06-14", steps: 5000 }], "2026-06-15"),
        await days("2026-06-12", [6000, 6000, 6000, 1000]));
    check("…lowering it doesn't make a run of the days before", r.current === 1, JSON.stringify(r));

    // A year: a 16-day run ending 2025-10-20, a 16-day run before it (the
    // later one is "Best"), and the current 6 (today reached).
    r = await S(S => {
        const today = "2026-06-15", list = [];
        for (let i = 364; i >= 0; i--) {
            const date = S.addDays(today, -i);
            const inRun = (date >= "2025-10-05" && date <= "2025-10-20") || (date >= "2025-08-01" && date <= "2025-08-16")
                || date >= "2026-06-10" || date === "2025-12-25";
            list.push({ date, steps: inRun ? 10000 + i : 4000 });
        }
        return { n: list.length, first: list[0].date, s: S.streaks(list, [], today) };
    });
    check("best over a year: the longest run (the latest of equal ones) and its last day",
        r.n === 365 && eq(r.s, { current: 6, best: 16, bestEndedOn: "2025-10-20", todayDone: true }), JSON.stringify(r));
    r = await S(S => S.streaks([], [], "2026-06-15"));
    check("…no days: nothing", eq(r, { current: 0, best: 0, bestEndedOn: null, todayDone: false }), JSON.stringify(r));
    r = await S((S, d) => S.streaks(d, [], "2026-06-15"), await days("2026-06-14", [12000, 12000, 12000]));
    check("…days after today left out", r.current === 2 && r.bestEndedOn === "2026-06-15", JSON.stringify(r));

    // --- weekSoFar (today Wednesday 2026-06-17) ---
    const goalUp = [{ from: "2026-06-16", steps: 12000 }];
    r = await S((S, d, goals) => S.weekSoFar(d, goals, "2026-06-17"),
        await days("2026-06-14", [20000, 11000, 11000, 3000]), goalUp);
    check("week: Mon–Sun, each day by its own goal, today not counted until reached",
        r.days.length === 7 && r.days[0].date === "2026-06-15" && r.days[6].date === "2026-06-21"
        && eq(r.days.map(d => d.atGoal), [true, false, false, false, false, false, false])
        && eq(r.days.map(d => d.future), [false, false, false, true, true, true, true])
        && eq(r.days.map(d => d.steps), [11000, 11000, 3000, 0, 0, 0, 0]) && r.atGoal === 1 && r.of === 2, JSON.stringify(r));
    r = await S((S, d, goals) => S.weekSoFar(d, goals, "2026-06-17"),
        await days("2026-06-15", [11000, 12500, 12000]), goalUp);
    check("…today reached: counted", r.atGoal === 3 && r.of === 3, JSON.stringify({ atGoal: r.atGoal, of: r.of }));
    r = await S((S, d) => S.weekSoFar(d, [], "2026-06-21"), await days("2026-06-15", [10000, 0, 10000, 10000, 10000, 10000, 9000]));
    check("…on Sunday: the whole week, a missed day not at goal", r.atGoal === 5 && r.of === 6 && !r.days.some(d => d.future), JSON.stringify({ atGoal: r.atGoal, of: r.of }));
    r = await S(S => S.weekSoFar([], [], "2026-06-15"));
    check("…Monday with nothing yet: 0 of 0", r.atGoal === 0 && r.of === 0 && r.days[0].date === "2026-06-15", JSON.stringify({ atGoal: r.atGoal, of: r.of }));

    // --- rangeSummary ---
    r = await S((S, d) => S.rangeSummary(d, [{ from: "2026-06-13", steps: 8000 }]),
        await days("2026-06-10", [12000, 0, 8000, 8000, 12000, 6000]));
    check("range: total, average over every day, days at their goal, best (the latest of equal days)",
        eq(r, { total: 46000, average: 7667, atGoal: 3, of: 6, best: { date: "2026-06-14", steps: 12000 } }), JSON.stringify(r));
    r = await S(S => [S.rangeSummary([], []), S.rangeSummary([{ date: "2026-06-10", steps: 0 }], [])]);
    check("…empty, and all none: no best", eq(r[0], { total: 0, average: 0, atGoal: 0, of: 0, best: null })
        && eq(r[1], { total: 0, average: 0, atGoal: 0, of: 1, best: null }), JSON.stringify(r));

    // --- weeklyAverages across a month end ---
    r = await S((S, d) => S.weeklyAverages(d), await days("2026-10-28", [7000, 7000, 7000, 7000, 7000,
        1000, 2000, 3000, 4000, 5000, 6000, 7000, 9999]));
    check("weekly averages across a month end: Monday weeks, a part week averages its own days",
        eq(r, [{ weekStart: "2026-10-26", average: 7000 }, { weekStart: "2026-11-02", average: 4000 },
            { weekStart: "2026-11-09", average: 9999 }]), JSON.stringify(r));

    // --- across clock changes (in time zones that have them) ---
    for (const [zone, sunday] of [["Pacific/Auckland", "2026-09-27"], ["America/New_York", "2026-11-01"], ["Europe/London", "2026-03-29"]]) {
        await page.emulateTimezone(zone);
        r = await S((S, sunday) => {
            const changes = new Date(S.addDays(sunday, -1) + "T12:00").getTimezoneOffset() !== new Date(S.addDays(sunday, 1) + "T12:00").getTimezoneOffset();
            const list = [];
            for (let i = -13; i <= 7; i++) list.push({ date: S.addDays(sunday, i), steps: i <= 0 ? 7000 : 9000 });
            return {
                changes,
                monday: S.mondayIsoOf(sunday), next: S.addDays(sunday, 1), back: S.addDays(S.addDays(sunday, 1), -1),
                weeks: S.weeklyAverages(list)
            };
        }, sunday);
        check(`${zone}: the clocks change on ${sunday}, days still step one at a time`, r.changes && r.next === dayAfter(sunday) && r.back === sunday, JSON.stringify(r));
        check(`…weeks end on that Sunday and start on the Monday after`, eq(r.weeks.map(w => w.weekStart), [addIso(sunday, -13), addIso(sunday, -6), addIso(sunday, 1)])
            && eq(r.weeks.map(w => w.average), [7000, 7000, 9000]), JSON.stringify(r.weeks));
    }

    // --- dailySteps from Health (in a zone with a clock change in the last year) ---
    await page.emulateTimezone("Pacific/Auckland");
    await installHealthStub(page, { steps: iso => Number(iso.slice(5, 7)) * 1000 + Number(iso.slice(8)), asked: true });
    const want = iso => Number(iso.slice(5, 7)) * 1000 + Number(iso.slice(8));
    const today = await S(S => S.todayIso());
    check("todayIso is the page's local day", today === await page.evaluate(() => new Date().toLocaleDateString("en-CA")), today);
    const calls = () => page.evaluate(() => window.__healthCalls.filter(c => c.method === "queryAggregated").map(c => c.options));
    const clearCalls = () => page.evaluate(() => { window.__healthCalls = []; });

    r = await S((S, from, to) => S.dailySteps(from, to), "2026-09-20", "2026-10-04");
    let q = await calls();
    check("days across the clock change: each its own count, in one call",
        r.length === 15 && r.every(d => d.steps === want(d.date)) && r[7].date === "2026-09-27" && q.length === 1
        && q[0].dataType === "steps" && q[0].bucket === "day" && q[0].aggregation === "sum", JSON.stringify({ r, q }));
    // Midnights in the page's zone (Auckland), not Node's: CI runs in UTC.
    const pageMidnight = iso => page.evaluate(iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).getTime(); }, iso);
    check("…from that day's midnight to the midnight after the last",
        q[0] && new Date(q[0].startDate).getTime() === await pageMidnight("2026-09-20")
        && new Date(q[0].endDate).getTime() === await pageMidnight("2026-10-05"), JSON.stringify(q[0]));

    await clearCalls();
    const yearFrom = await S((S, t) => S.addDays(t, -364), today);
    r = await S((S, from, to) => S.dailySteps(from, to), yearFrom, today);
    q = await calls();
    check("a year to today: 365 days, today last, in one Health call",
        r.length === 365 && r[0].date === yearFrom && r[364].date === today && r.every(d => d.steps === want(d.date)) && q.length === 1,
        JSON.stringify({ n: r.length, first: r[0] && r[0].date, last: r[r.length - 1] && r[r.length - 1].date, calls: q.length }));
    check("…up to now", q[0] && Math.abs(new Date(q[0].endDate) - Date.now()) < 60000, q[0] && q[0].endDate);

    await clearCalls();
    r = await S((S, t) => S.dailySteps(S.addDays(t, -30), S.addDays(t, -1)), today);
    check("days before today read again: from memory, no call", r.length === 30 && (await calls()).length === 0, String(r.length));

    await setStubSteps(page, { [today]: 4321, [addIso(today, -1)]: 1 });
    r = await S((S, t) => S.dailySteps(S.addDays(t, -6), t), today);
    q = await calls();
    check("today is always read again (and only today)", r.length === 7 && r[6].steps === 4321 && r[5].steps === want(addIso(today, -1))
        && q.length === 1 && new Date(q[0].startDate).getTime() === await pageMidnight(today),
        JSON.stringify({ r, q }));

    await clearCalls();
    r = await S((S, t) => S.dailySteps(S.addDays(t, -2), S.addDays(t, 5)), today);
    check("a range past today stops at today", r.length === 3 && r[2].date === today, JSON.stringify(r));
    r = await S((S, t) => S.dailySteps(S.addDays(t, 1), S.addDays(t, 5)), today);
    check("…all to come: nothing, no call", r.length === 0, JSON.stringify(r));

    await clearCalls();
    r = await S((S, t) => S.dailySteps(S.addDays(t, -499), S.addDays(t, -400)), today);
    q = await calls();
    check("days not read yet are read (100 days a year and more ago)", r.length === 100 && r.every(d => d.steps === 0) && q.length === 1,
        JSON.stringify({ n: r.length, calls: q.length }));

    await installHealthStub(page, { steps: {}, failQuery: true });
    const failed = await S(async (S, t) => { try { await S.dailySteps(S.addDays(t, -3), t); return false; } catch (e) { return true; } }, today);
    check("Health can't be read: dailySteps rejects", failed);
    await page.emulateTimezone();

    // --- the goal history from the server ---
    // The server's answer, stood in for in the page (no endpoint needed).
    const answerGoals = (status, body) => page.evaluate((status, body) => {
        if (!window.__realFetch) window.__realFetch = window.fetch;
        window.__goalFetches = 0;
        window.__goalList = body;
        window.fetch = (url, opts) => {
            if (String(url).includes("/profile/step-goal")) {
                window.__goalFetches++;
                const method = (opts && opts.method) || "GET";
                let json = window.__goalList;
                if (method === "PUT") {
                    const { steps, from } = JSON.parse(opts.body);
                    window.__goalList = [...window.__goalList.filter(g => g.from !== from), { from, steps }];
                    json = { stepGoal: steps };
                }
                return Promise.resolve(new Response(JSON.stringify(json), { status: method === "PUT" ? 200 : status, headers: { "Content-Type": "application/json" } }));
            }
            return window.__realFetch(url, opts);
        };
    }, status, body);

    await answerGoals(404, { error: "Not Found" });
    r = await S(async S => ({ goals: await S.loadStepGoals({ fresh: true }), now: S.currentStepGoal() }));
    check("no step goals on the server (404): none, 10,000", eq(r, { goals: [], now: 10000 }), JSON.stringify(r));
    await answerGoals(500, {});
    r = await S(async S => ({ goals: await S.loadStepGoals({ fresh: true }), now: S.currentStepGoal() }));
    check("…a failed load: none, 10,000", eq(r, { goals: [], now: 10000 }), JSON.stringify(r));

    const history = [{ from: "2026-01-01", steps: 12000 }, { from: "2025-06-01", steps: 8000 }];
    await answerGoals(200, history);
    r = await S(async S => ({ goals: await S.refreshStepGoals(), now: S.currentStepGoal() }));
    check("the history loaded (oldest first) and today's goal from it",
        eq(r.goals, [history[1], history[0]]) && r.now === 12000, JSON.stringify(r));
    r = await S(async S => { await S.loadStepGoals(); await S.loadStepGoals(); return window.__goalFetches; });
    check("…kept: loading again doesn't fetch", r === 1, String(r));
    await answerGoals(500, {});
    r = await S(async S => ({ goals: await S.loadStepGoals({ fresh: true }), now: S.currentStepGoal() }));
    check("…a failed refetch keeps what's known", r.now === 12000 && r.goals.length === 2, JSON.stringify(r));

    await answerGoals(200, history);
    // The page's own today: its zone is the machine's again (UTC on CI), so
    // the Auckland `today` above may be a day ahead.
    r = await S(async S => {
        const t = S.todayIso();
        const profile = await S.setStepGoal(15500, t);
        return { t, profile, now: S.currentStepGoal(), goals: await S.loadStepGoals() };
    });
    check("setStepGoal: saved, today's goal at once", r.profile.stepGoal === 15500 && r.now === 15500
        && eq(r.goals[r.goals.length - 1], { from: r.t, steps: 15500 }), JSON.stringify(r));

    await page.evaluate(() => { window.fetch = window.__realFetch; });
});

function addIso(iso, n) {
    const [y, m, d] = iso.split("-").map(Number);
    const x = new Date(Date.UTC(y, m - 1, d + n));
    return x.toISOString().slice(0, 10);
}

function dayAfter(iso) {
    return addIso(iso, 1);
}
