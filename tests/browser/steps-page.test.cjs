/* The Steps page (views/steps.js, components/barChart.js), with Apple
   Health stood in for (healthStub.cjs) and the step goal's two calls
   answered in the page (GET /profile/step-goals, PUT /profile/step-goal):
   the test backend may not have them, and a failed save is wanted too.

   In a browser: the note where the counts go, the goal still editable.
   Before Health is asked: Connect Health, then the counts. Overview:
   today's card, this week a box a day (ticks at goal, counts), "n of m
   days at goal", both streaks (and with none), the recent days and Show
   older days. The goal sheet: − / +, quick picks, the limits, a failed
   save keeping the sheet, a save reflected (past days keep their goal).
   Trends: each range's bars, average, days at goal and best day; the
   range kept. The switch and its route; the pinned top; no tab bar; Back
   to Home or Settings. */
const { run } = require("./harness.cjs");
const { installHealthStub, setStubSteps, dayIso } = require("./healthStub.cjs");

// The goal's calls, answered in the page (kept over a reload).
function goalStub() {
    const KEY = "__goalStub";
    const realFetch = window.fetch;
    window.__goalCalls = [];
    window.fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input.url;
        let cfg = null;
        try { cfg = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { /* none */ }
        if (!cfg || !/\/profile\/step-goals?(\?|$)/.test(url)) return realFetch(input, init);
        const method = (init && init.method) || "GET";
        window.__goalCalls.push({ method, url, body: init && init.body });
        const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
        if (method === "PUT") {
            if (cfg.failSave) return json(500, { error: "down" });
            const b = JSON.parse(init.body);
            cfg.goals = cfg.goals.filter(g => g.from < b.from).concat({ from: b.from, steps: b.steps });
            sessionStorage.setItem(KEY, JSON.stringify(cfg));
            return json(200, { stepGoal: b.steps });
        }
        return json(200, cfg.goals);
    };
}

run({ prefix: "stepspage", workoutName: "Step Page", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const setGoals = (cfg) => page.evaluate(c => sessionStorage.setItem("__goalStub", JSON.stringify(c)), cfg);
    await page.evaluateOnNewDocument(goalStub);
    await setGoals({ goals: [], failSave: false });

    const fmt = n => Math.round(n).toLocaleString("en-NZ");
    const short = n => n < 1000 ? String(n) : `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    const parse = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
    const today = dayIso(0);
    const GOAL = 10000;
    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    // A year of steps: today on its way, 6 days at goal before it, a miss,
    // a 17-day run 40-56 days ago, otherwise two at goal and one under.
    const counts = [];   // counts[k]: k days ago
    for (let k = 0; k < 365; k++) {
        let n;
        if (k === 0) n = 8437;
        else if (k <= 6) n = [0, 10870, 13405, 10120, 12890, 10530, 11240][k];
        else if (k === 7) n = 6120;
        else if (k >= 40 && k <= 56) n = 10300 + (k % 5) * 610;
        else if (k > 300) n = 0;
        else n = k % 3 === 0 ? 4000 + k * 7 : 10000 + k * 11;
        counts.push(n);
    }
    const steps = {};
    counts.forEach((n, k) => { if (n) steps[dayIso(-k)] = n; });

    const reloadOn = async hash => {
        await page.evaluate(h => { location.hash = h; }, hash);
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await page.waitForSelector("#steps-body > *");
        await page.evaluate(() => document.fonts.ready);
        await t.settle();
    };
    const text = sel => page.$eval(sel, el => el.textContent.replace(/\s+/g, " ").trim()).catch(() => null);

    /* --- In a browser: no Health --- */
    await reloadOn("#/steps");
    check("browser: the route opens the page", (await text(".steps-head .page-title")) === "Steps");
    check("browser: the note where the counts go", (await text("#steps-note")) === "From Apple Health, in the iPhone app");
    check("…no week, no recent days", !(await page.$(".steps-week")) && !(await page.$("#steps-days")));
    check("…the goal still there and editable", (await text("#steps-goal-text")) === "10,000" && !!(await page.$("#steps-edit-goal")));
    check("no tab bar", await page.$eval("#bottom-nav", el => getComputedStyle(el).display === "none"));
    await t.shot("steps-page-browser");
    await page.click('.steps-tabs [data-tab="trends"]');
    await page.waitForSelector("#steps-trend .steps-note");
    check("browser Trends: the note too", (await text("#steps-trend .steps-note")) === "From Apple Health, in the iPhone app");
    await page.click('.steps-tabs [data-tab="overview"]');

    /* --- Before Health is asked: Connect Health --- */
    await installHealthStub(page, { steps, asked: false });
    await reloadOn("#/steps");
    check("not asked: Connect Health", !!(await page.$("#steps-connect")));
    check("…Health not read yet", await page.evaluate(() => window.__healthCalls.filter(c => c.plugin === "Health").length === 0), await page.evaluate(() => JSON.stringify(window.__healthCalls)));
    await t.shot("steps-page-connect");
    await page.click("#steps-connect");
    check("Connect: asked for steps, then the counts", await t.waitFor(() => {
        const c = document.getElementById("steps-today-count");
        return c && c.textContent === "8,437";
    }));
    check("…asked once, read only", await page.evaluate(() => {
        const asks = window.__healthCalls.filter(c => c.method === "requestAuthorization");
        return asks.length === 1 && JSON.stringify(asks[0].options) === JSON.stringify({ read: ["steps"] });
    }));
    await t.settle();

    /* --- Overview --- */
    await reloadOn("#/steps");
    check("today: the count", (await text("#steps-today-count")) === "8,437");
    check("…of the goal, Edit goal", (await text(".steps-today .steps-muted")) === "of 10,000 steps today · Edit goal", await text(".steps-today .steps-muted"));
    check("…the meter at 84%", await page.$eval("#steps-today-fill", el => el.style.width) === "84.4%");
    check("…to go", (await text("#steps-to-go")) === "1,563 to go");

    // This week, Monday on: the days so far each with its count and a tick at goal.
    const dow = (parse(today).getDay() + 6) % 7;   // 0 = Monday
    const week = Array.from({ length: 7 }, (_, i) => {
        const k = dow - i;   // days ago
        return k < 0 ? { future: true } : { n: counts[k], hit: counts[k] >= GOAL, today: k === 0 };
    });
    const shownWeek = await page.$$eval(".steps-wd", els => els.map(el => ({
        text: el.querySelector(".steps-wd-box").textContent.trim(),
        tick: !!el.querySelector(".steps-wd-badge"),
        done: el.classList.contains("done"), today: el.classList.contains("today"), future: el.classList.contains("future")
    })));
    check("week: 7 boxes", shownWeek.length === 7);
    check("…counts in the days so far, none in days to come", week.every((w, i) => w.future
        ? shownWeek[i].future && shownWeek[i].text === "" : shownWeek[i].text === short(w.n)), JSON.stringify(shownWeek));
    check("…ticks on the days at goal", week.every((w, i) => !!w.hit === shownWeek[i].tick && !!w.hit === shownWeek[i].done));
    check("…today marked", shownWeek[dow].today && shownWeek.filter(w => w.today).length === 1);
    const atGoal = week.filter(w => w.hit).length;
    const of = dow;   // today counts once reached; it isn't
    check("…n of m days at goal", (await text("#steps-week-count")) === (of === 0 ? "Week starts today" : `${atGoal} of ${of} ${of === 1 ? "day" : "days"} at goal`),
        await text("#steps-week-count"));

    // Mid-week (the page's clock on this week's Thursday): Mon and Wed at
    // goal, Tue under, Thu today to go, Fri-Sun to come.
    {
        const mon = parse(today);
        mon.setDate(mon.getDate() - dow);
        const thu = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 3, 12);
        const iso = n => new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + n).toLocaleDateString("en-CA");
        await setStubSteps(page, { [iso(0)]: 11200, [iso(1)]: 9000, [iso(2)]: 12900, [iso(3)]: 8437 });
        await page.evaluate(now => sessionStorage.setItem("__testClock", JSON.stringify({ now })), thu.getTime());
        await reloadOn("#/steps");
        const w = await page.$$eval(".steps-wd", els => els.map(el => [
            el.querySelector(".steps-wd-box").textContent.trim(), el.querySelector(".steps-wd-badge") ? "tick" : "",
            el.classList.contains("today") ? "today" : "", el.classList.contains("future") ? "future" : ""].filter(Boolean).join(" ")));
        check("mid-week: counts, ticks at goal, today, days to come empty",
            JSON.stringify(w) === JSON.stringify(["11.2k tick", "9k", "12.9k tick", "8.4k today", "future", "future", "future"]), JSON.stringify(w));
        check("…2 of 3 days at goal (today not yet)", (await text("#steps-week-count")) === "2 of 3 days at goal", await text("#steps-week-count"));
        await t.shot("steps-page-week-midweek");
        await page.evaluate(() => sessionStorage.removeItem("__testClock"));
        await setStubSteps(page, steps);
        await reloadOn("#/steps");
    }

    // Streaks: 6 to yesterday (today to go); the best 17, ended 40 days ago.
    check("current streak: 6 days", (await text("#steps-streak-now")) === "6days Current streak", await text("#steps-streak-now"));
    const bestEnd = parse(dayIso(-40));
    const bestMonth = bestEnd.toLocaleDateString("en-GB", { month: "long", ...(bestEnd.getFullYear() !== parse(today).getFullYear() ? { year: "numeric" } : {}) });
    check("best streak: 17 days, the month it ended", (await text("#steps-streak-best")) === `17days Best · ${bestMonth}`, await text("#steps-streak-best"));

    // Recent days: the 14 before today, newest first.
    const rowDate = iso => { const d = parse(iso); return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
    const rows = () => page.$$eval(".steps-day", els => els.map(el => ({
        date: el.querySelector(".steps-day-date").textContent, n: el.querySelector(".steps-day-count").textContent,
        hit: el.querySelector(".steps-mini").classList.contains("hit"), w: el.querySelector(".steps-mini-fill").style.width
    })));
    let r = await rows();
    check("recent days: 14", r.length === 14, String(r.length));
    check("…newest first, from yesterday, with counts", r.every((x, i) => x.date === rowDate(dayIso(-(i + 1))) && x.n === fmt(counts[i + 1])), JSON.stringify(r.slice(0, 3)));
    check("…meters green at goal, rose under", r.every((x, i) => x.hit === counts[i + 1] >= GOAL) && r[6].w === "61.2%", JSON.stringify(r[6]));
    await t.shot("steps-page-overview");
    await page.click("#steps-more");
    r = await rows();
    check("Show older days: 14 more", r.length === 28 && r[27].date === rowDate(dayIso(-28)), String(r.length));
    for (let i = 0; i < 30 && await page.$("#steps-more"); i++) await page.click("#steps-more");
    r = await rows();
    check("…up to the year, then no more", r.length === 364 && !(await page.$("#steps-more")), String(r.length));

    /* --- Pinned top --- */
    const where = () => page.evaluate(() => {
        const head = document.querySelector(".pinned-head");
        const top = sel => Math.round(document.querySelector(sel).getBoundingClientRect().top);
        return {
            inHead: ["#steps-back-btn", ".steps-head .page-title", ".steps-tabs"].every(s => head.contains(document.querySelector(s))),
            back: top("#steps-back-btn"), title: top(".steps-head .page-title"), tabs: top(".steps-tabs"),
            gap: Math.round(document.querySelector(".steps-head .page-title").getBoundingClientRect().top - document.querySelector("#steps-back-btn").getBoundingClientRect().bottom),
            scroll: document.getElementById("app-scroll").scrollTop,
            edge: getComputedStyle(head).borderBottomWidth, shadow: getComputedStyle(head).boxShadow
        };
    });
    await page.evaluate(() => document.getElementById("app-scroll").scrollTo(0, 0));
    await t.settle();
    const before = await where();
    check("pinned: Back, the title and the switch", before.inHead && before.edge === "2px" && before.shadow === "none", JSON.stringify(before));
    check("…Back and the title close together", before.gap <= 12, String(before.gap));
    await page.evaluate(() => { const s = document.getElementById("app-scroll"); s.scrollTop = s.scrollHeight; });
    await t.settle();
    const after = await where();
    check("scrolled: the top stays put, with its shadow", after.scroll > 500 && after.back === before.back && after.title === before.title
        && after.tabs === before.tabs && after.shadow !== "none", JSON.stringify(after));
    await t.shot("steps-page-scrolled");

    /* --- The goal sheet --- */
    await reloadOn("#/steps");
    const sheetValue = () => text("#steps-goal-value");
    await page.click("#steps-edit-goal");
    await page.waitForSelector(".sheet-backdrop.open .steps-goal-sheet");
    await t.settle();
    check("sheet: Daily goal, at the goal", (await text(".steps-goal-sheet .sheet-title")) === "Daily goal" && (await sheetValue()) === "10,000");
    check("…10,000 picked", (await text(".steps-goal-pick.selected")) === "10,000");
    await t.shot("steps-page-goal-sheet");
    await page.click("#steps-goal-plus");
    check("+ adds 500", (await sheetValue()) === "10,500" && !(await page.$(".steps-goal-pick.selected")));
    await page.click("#steps-goal-minus");
    await page.click("#steps-goal-minus");
    check("− takes 500", (await sheetValue()) === "9,500");
    await page.click('.steps-goal-pick[data-steps="6000"]');
    check("quick pick 6,000", (await sheetValue()) === "6,000" && (await text(".steps-goal-pick.selected")) === "6,000");
    // A mouse over a quick goal leaves it white (other pills tint pink).
    const bg = sel => page.$eval(sel, el => getComputedStyle(el).backgroundColor);
    const plain = await bg('.steps-goal-pick[data-steps="8000"]');
    await page.hover('.steps-goal-pick[data-steps="8000"]');
    await t.settle();
    check("no hover tint on a quick goal", (await bg('.steps-goal-pick[data-steps="8000"]')) === plain
        && (await bg(".steps-goal-pick.selected")) !== plain);
    for (let i = 0; i < 12; i++) await page.$eval("#steps-goal-minus", b => b.click());
    check("down to 1,000, − off", (await sheetValue()) === "1,000" && await page.$eval("#steps-goal-minus", b => b.disabled));
    await page.click('.steps-goal-pick[data-steps="15000"]');
    for (let i = 0; i < 75; i++) await page.$eval("#steps-goal-plus", b => b.click());
    check("up to 50,000, + off", (await sheetValue()) === "50,000" && await page.$eval("#steps-goal-plus", b => b.disabled));
    await page.click('.steps-goal-pick[data-steps="12000"]');

    // A failed save says so and keeps the sheet.
    await setGoals({ goals: [], failSave: true });
    await page.click("#steps-goal-save");
    check("failed save: says so", await t.waitFor(() => /Couldn't save/.test(document.getElementById("steps-goal-status").textContent)));
    await t.settle();
    check("…the sheet stays, with 12,000", !!(await page.$(".sheet-backdrop.open .steps-goal-sheet")) && (await sheetValue()) === "12,000");
    check("…the page keeps the old goal", (await text("#steps-goal-text")) === "10,000");
    await t.shot("steps-page-goal-failed");

    // Saved: from today; the page redraws; past days keep 10,000.
    await setGoals({ goals: [], failSave: false });
    await page.click("#steps-goal-save");
    check("saved: the sheet closes", await t.waitFor(() => !document.querySelector(".sheet-backdrop")));
    await t.settle();
    const put = await page.evaluate(() => window.__goalCalls.filter(c => c.method === "PUT").pop());
    check("…sent 12,000 from today", put && JSON.parse(put.body).steps === 12000 && JSON.parse(put.body).from === today, put && put.body);
    check("…today against 12,000", (await text("#steps-goal-text")) === "12,000" && (await text("#steps-to-go")) === "3,563 to go");
    check("…past days keep theirs: the streak still 6", (await text("#steps-streak-now")) === "6days Current streak");
    await reloadOn("#/steps");
    check("…and after a reload", (await text("#steps-goal-text")) === "12,000");

    /* --- Trends --- */
    await page.click('.steps-tabs [data-tab="trends"]');
    await page.waitForSelector("#steps-chart .bar-chart");
    check("Trends: the route", await page.evaluate(() => location.hash) === "#/steps/trends");
    check("…the switch shows it", (await text(".steps-tabs .tab-switch-btn.selected")) === "Trends");
    const goalsNow = [{ from: today, steps: 12000 }];
    const goalOn = iso => (goalsNow[0].from <= iso ? 12000 : GOAL);
    const monday = iso => { const d = parse(iso); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.toLocaleDateString("en-CA"); };
    const addDays = (iso, n) => { const d = parse(iso); d.setDate(d.getDate() + n); return d.toLocaleDateString("en-CA"); };
    const chart = () => page.evaluate(() => ({
        bars: [...document.querySelectorAll(".bar-chart-bar")].map(b => ({ h: parseFloat(b.style.height), hit: b.classList.contains("hit"), cur: b.classList.contains("current") })),
        avg: document.getElementById("steps-avg").firstChild.textContent,
        atGoal: document.getElementById("steps-at-goal").textContent.replace(/\s+/g, " ").trim(),
        best: document.getElementById("steps-best-day").textContent,
        bestDate: (document.querySelector("#steps-best-day + small") || {}).textContent,
        total: document.getElementById("steps-total").textContent,
        label: document.querySelector(".steps-range-label").textContent,
        goal: document.querySelector(".bar-chart-goal-label").textContent,
        ticks: [...document.querySelectorAll(".bar-chart-tick")].map(x => x.textContent),
        selected: document.querySelector(".steps-ranges .bw-range.selected").textContent
    }));
    for (const [key, n, weekly, label] of [["1W", 7, false, "Last 7 days"], ["1M", 30, false, "Last 30 days"], ["3M", 13, true, "Last 3 months"], ["1Y", 52, true, "Last 12 months"]]) {
        await page.click(`.steps-ranges [data-range="${key}"]`);
        await t.settle();
        const c = await chart();
        const start = weekly ? addDays(monday(today), -(n - 1) * 7) : dayIso(-(n - 1));
        const ks = counts.map((s, k) => ({ k, s, iso: dayIso(-k) })).filter(x => x.iso >= start).reverse();
        const total = ks.reduce((a, x) => a + x.s, 0);
        const hits = ks.filter(x => x.s >= goalOn(x.iso)).length;
        const best = ks.reduce((a, x) => (x.s > a.s ? x : a));
        check(`${key}: ${n} bars, the last current`, c.bars.length === n && c.bars[n - 1].cur && c.bars.filter(b => b.cur).length === 1, String(c.bars.length));
        check(`${key}: the daily average`, c.avg === fmt(total / ks.length), `${c.avg} vs ${fmt(total / ks.length)}`);
        check(`${key}: days at goal`, c.atGoal === `${hits} of ${ks.length}`, c.atGoal);
        check(`${key}: best day`, c.best === fmt(best.s) && c.bestDate === `${parse(best.iso).getDate()} ${MONTHS[parse(best.iso).getMonth()]}`, `${c.best} ${c.bestDate}`);
        check(`${key}: total, label, goal line`, c.total === (total >= 1e6 ? `${(total / 1e6).toFixed(2)}M` : fmt(total)) && c.label === label && c.goal === "12k goal",
            `${c.total} ${c.label} ${c.goal}`);
        if (!weekly) {
            check(`${key}: bars at goal darker`, c.bars.every((b, i) => b.hit === ks[i].s >= goalOn(ks[i].iso)));
            const maxH = Math.max(...c.bars.map(b => b.h)), maxS = Math.max(...ks.map(x => x.s));
            check(`${key}: bar heights by the day's steps`, c.bars.every((b, i) => Math.abs(b.h / maxH - ks[i].s / maxS) < 0.01));
        }
        if (key === "1W") check("1W: a letter a day", c.ticks.length === 7 && c.ticks[6] === "MTWTFSS"[(parse(today).getDay() + 6) % 7], c.ticks.join(""));
        if (key === "1M") {
            check("1M: dates under it, Today last", c.ticks.length === 4 && c.ticks[3] === "Today", c.ticks.join("|"));
            await t.shot("steps-page-trends");
        }
        if (weekly) check(`${key}: month names under it`, c.ticks.length >= 2 && c.ticks.every(x => /^[A-Z][a-z]{2,3}$/.test(x)), c.ticks.join("|"));
        if (key === "1Y") await t.shot("steps-page-trends-1y");
    }

    // The range kept: over the switch, and over leaving and coming back.
    await page.click('.steps-ranges [data-range="3M"]');
    await page.click('.steps-tabs [data-tab="overview"]');
    await page.waitForSelector("#steps-today-count");
    check("Overview: the route", await page.evaluate(() => location.hash) === "#/steps");
    await page.click('.steps-tabs [data-tab="trends"]');
    await page.waitForSelector("#steps-chart .bar-chart");
    check("range kept over the switch", (await chart()).selected === "3M");

    /* --- Back --- */
    await page.click('.steps-tabs [data-tab="overview"]');
    await page.click("#steps-back-btn");
    check("Back: Home", !!(await page.waitForSelector("#home-day-card", { timeout: 5000 }).catch(() => null)));
    // Opened from Settings: Back says Settings and goes there.
    await page.evaluate(async () => {
        const { renderStepsPage } = await import("/src/views/steps.js");
        await renderStepsPage({ from: "settings", tab: "trends" });
    });
    await page.waitForSelector("#steps-chart .bar-chart");
    check("from Settings: Back says so", (await text("#steps-back-btn")) === "Settings");
    check("range kept while the app is open", (await chart()).selected === "3M");
    await reloadOn("#/steps/trends");
    check("reload on Trends: Trends, Back still to Settings", (await text(".steps-tabs .tab-switch-btn.selected")) === "Trends"
        && (await text("#steps-back-btn")) === "Settings");
    await page.click("#steps-back-btn");
    check("Back: Settings", !!(await page.waitForSelector("#settings-back-btn", { timeout: 5000 }).catch(() => null)));

    /* --- No streak; today reached --- */
    await setStubSteps(page, {});
    await reloadOn("#/steps");
    check("no steps: 0 days, Start one today", (await text("#steps-streak-now")) === "0days Start one today", await text("#steps-streak-now"));
    check("…no best yet: –", (await text("#steps-streak-best")) === "– Best streak", await text("#steps-streak-best"));
    check("…today: none from Health", (await text("#steps-to-go")) === "None from Apple Health");
    await t.shot("steps-page-no-streak");
    await setStubSteps(page, { [today]: 12500, [dayIso(-1)]: 11000 });
    await reloadOn("#/steps");
    check("today reached: Goal reached, the meter full", (await text("#steps-to-go")) === "Goal reached"
        && await page.$eval("#steps-today-fill", el => el.style.width) === "100%");
    check("…and it counts in the streak", (await text("#steps-streak-now")) === "2days Current streak", await text("#steps-streak-now"));
    check("…and in the week", (await text("#steps-week-count")) === `${dow === 0 ? 1 : 2} of ${dow + 1} ${dow === 0 ? "day" : "days"} at goal`, await text("#steps-week-count"));
});
