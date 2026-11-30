/* Home's header and week strip (views/home.js): wordmark + gear, "Hi,
   name" with the selected day and Today, seven days marked done (green, ✓
   badge), planned (dashed) and today (dark letter pill), a ring on the
   selected one. The strip is one long run of days to scroll through (no
   arrows); scrolling leaves the pick alone, tapping a day picks it; Today comes back. The line under the strip
   counts the shown week's sessions against this week's goal. */
const { run, monday } = require("./harness.cjs");

function addDays(iso, n) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d + n).toLocaleDateString("en-CA");
}

run({ prefix: "homeweek", workoutName: "Week Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const today = new Date().toLocaleDateString("en-CA");
    const thisMon = monday();
    const lastMon = addDays(thisMon, -7);
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);

    // One workout finished today (sessions always take today's date), a
    // plan on another day this week and one next week. Last week can't be
    // seeded through the API, so its answer is made up here: two sessions
    // on the Monday.
    const done = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
    await t.api("POST", `/sessions/${done.id}/sets?exerciseId=${bench.id}`, { weight: 50, reps: 5 });
    await t.api("POST", `/sessions/${done.id}/finish`, {});
    const session = id => ({ sessionId: id, workoutId: workout.id, workoutName: "Week Day", sets: 1, durationSeconds: 1800 });
    t.setOnRequest((req, url) => {
        if (req.method() !== "GET" || !url.includes(`/sessions/week?weekStart=${lastMon}`)) return false;
        req.respond({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" },
            body: JSON.stringify([0, 1, 2, 3, 4, 5, 6].map(i => ({ date: addDays(lastMon, i), done: i === 0, planned: false,
                sessions: i === 0 ? [session(1), session(2)] : [], plans: [] }))) });
        return true;
    });
    const plannedDay = today === addDays(thisMon, 6) ? addDays(thisMon, 5) : addDays(thisMon, 6);
    await t.api("POST", "/scheduled-workouts", { date: plannedDay, workoutId: workout.id });
    await t.api("POST", "/scheduled-workouts", { date: addDays(thisMon, 9), workoutId: workout.id });

    const overview = page.waitForResponse(r => r.url().includes("/sessions/overview"));
    await page.click('#bottom-nav [data-tab="home"]');
    await overview;
    await page.waitForFunction(() => document.getElementById("home-week-foot").textContent.trim() !== "");
    await t.settle();

    const strip = () => page.evaluate(() => ({
        days: [...document.querySelectorAll(".home-day.in-week")].map(d => ({
            date: d.dataset.date, cls: d.className, n: d.querySelector(".home-day-box").textContent.trim(),
            badge: !!d.querySelector(".home-day-badge")
        })),
        selDate: document.getElementById("home-sel-date").textContent,
        todayHere: document.getElementById("home-today-btn").classList.contains("here"),
        foot: document.getElementById("home-week-foot").textContent.replace(/\s+/g, " ").trim()
    }));
    // A week on screen with its days in (the line under the strip shows once they are).
    const weekShown = start => page.waitForFunction(m => document.querySelector(".home-day.in-week").dataset.date === m
        && document.getElementById("home-week-foot").textContent.trim() !== "", {}, start);

    // 1. Opens on this week, today selected
    let s = await strip();
    check("header: wordmark, sprig and gear", await page.evaluate(() =>
        !!document.querySelector(".home-top .home-title") && !!document.querySelector(".home-top .home-sprig")
        && !!document.querySelector("#home-settings-btn .home-gear")));
    check("greeting says Hi, Tester", (await page.$eval("#home-greeting", g => g.textContent)) === "Hi, Tester");
    check("seven days, Monday first", s.days.length === 7 && s.days[0].date === thisMon, s.days.map(d => d.date).join());
    const todayDay = s.days.find(d => d.date === today);
    check("today is marked and selected", /\btoday\b/.test(todayDay.cls) && /\bselected\b/.test(todayDay.cls), todayDay.cls);
    check("only one day is selected", s.days.filter(d => /\bselected\b/.test(d.cls)).length === 1);
    check("Today is faded on today", s.todayHere);
    // (Run on a Sunday the plan falls on Saturday, already past: skipped.)
    check("the plan this week shows dashed",
        new RegExp(plannedDay < today ? "\\bskipped\\b" : "\\bplanned\\b").test(s.days.find(d => d.date === plannedDay).cls));
    check("the date by the greeting is today's",
        s.selDate === new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", ""), s.selDate);
    check("today is done: green with a ✓, number kept", /\bdone\b/.test(todayDay.cls) && todayDay.badge
        && todayDay.n === String(new Date().getDate()), JSON.stringify(todayDay));
    check("this week's line: count against the goal, then the streak",
        /^1 \/ 3 sessions done this week ?· ?no streak yet$/.test(s.foot), s.foot);
    const pill = await page.$eval(".home-day.in-week.today .home-day-letter", l => getComputedStyle(l).backgroundColor);
    check("today's letter sits in a dark pill", pill === "rgb(59, 39, 35)", pill);
    // Thumb-sized: Today and the day boxes; the ring stays clear of the next box.
    const sizes = await page.evaluate(() => {
        const r = s => document.querySelector(s).getBoundingClientRect();
        const boxes = [...document.querySelectorAll(".home-day.in-week .home-day-box")].map(b => b.getBoundingClientRect());
        return { today: Math.round(r("#home-today-btn").height), arrows: document.querySelectorAll(".home-week-arrow").length,
            first: Math.round(boxes[0].left), last: Math.round(window.innerWidth - boxes[6].right),
            box: Math.round(boxes[0].width), gap: Math.round(boxes[1].left - boxes[0].right) };
    });
    check("Today button at least 34px tall", sizes.today >= 34, JSON.stringify(sizes));
    check("no arrows; the week fills the width, inside the screen", sizes.arrows === 0 && sizes.first >= 12 && sizes.last >= 12
        && sizes.first <= 24 && sizes.last <= 24, JSON.stringify(sizes));
    check("day boxes about 40px, ring clear of the next box", sizes.box >= 40 && sizes.gap >= 5, JSON.stringify(sizes));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check("no sideways overflow", overflow <= 0, overflow);
    await t.shot("home-week-01-today");

    // 2. Tap another day: it's selected, Today wakes up
    await page.click(`.home-day.in-week[data-date="${plannedDay}"]`);
    s = await strip();
    const ring = await page.$eval(`.home-day.in-week[data-date="${plannedDay}"] .home-day-box`, b => getComputedStyle(b).boxShadow);
    check("tapped day is selected with a ring", /\bselected\b/.test(s.days.find(d => d.date === plannedDay).cls) && ring.startsWith("rgb(59, 39, 35) 0px 0px 0px 2px"), ring);
    check("today keeps its pill, not selected", !/\bselected\b/.test(s.days.find(d => d.date === today).cls)
        && /\btoday\b/.test(s.days.find(d => d.date === today).cls));
    check("Today is no longer faded", !s.todayHere);
    await t.shot("home-week-02-tapped");

    // 3. Scrolling alone: the pick stays; last week is there, filled
    const weekday = (Date.UTC(...plannedDay.split("-").map((n, i) => i === 1 ? n - 1 : +n))
        - Date.UTC(...thisMon.split("-").map((n, i) => i === 1 ? n - 1 : +n))) / 86400000;
    await t.settle(); // last week was asked for ahead, with the overview
    const scrollBy = dx => page.evaluate(dx => document.getElementById("home-days").scrollBy({ left: dx, behavior: "instant" }), dx);
    const stripLeft = () => page.$eval("#home-days", el => el.scrollLeft);
    const left0 = await stripLeft();
    await scrollBy(-200);
    await new Promise(r => setTimeout(r, 400));
    await t.settle();
    s = await strip();
    check("scrolled: the strip moved", (await stripLeft()) < left0, `${left0} → ${await stripLeft()}`);
    check("scrolling alone keeps the pick and this week's line", /\bselected\b/.test(s.days.find(d => d.date === plannedDay).cls)
        && /done this week/.test(s.foot), s.foot);
    const drawn = await page.$eval(`#home-days .home-day[data-date="${lastMon}"]`, d => d.className);
    check("last week is drawn filled before it's picked", /\bdone\b/.test(drawn), drawn);
    await t.shot("home-week-03-scrolled");

    // Scrolled a week back and the same weekday tapped: last week picked
    await t.scrollWeek(-1);
    s = await strip(); // straight away, before any answer could come
    check("last week is filled the moment it's picked", s.days[0].date === lastMon && s.days[0].cls.split(" ").includes("done") && s.foot !== "", JSON.stringify(s.days[0]) + " " + s.foot);
    await weekShown(lastMon);
    await t.settle();
    s = await strip();
    check("its line and days are last week's", s.days[0].date === lastMon && s.days.length === 7, s.days[0].date);
    check("the tapped day is selected", /\bselected\b/.test(s.days[weekday].cls), s.days.map(d => d.cls).join(" | "));
    check("last Monday is done: green with a ✓, number kept",
        /\bdone\b/.test(s.days[0].cls) && s.days[0].badge && s.days[0].n === String(Number(lastMon.slice(8))), JSON.stringify(s.days[0]));
    check("no today mark in last week", !s.days.some(d => /\btoday\b/.test(d.cls)));
    check("only one day selected in the whole strip", await page.$$eval("#home-days .home-day.selected", d => d.length) === 1);
    check("last week's line counts both sessions, no goal", /^2 sessions done that week/.test(s.foot), s.foot);
    await page.click(`.home-day.in-week[data-date="${lastMon}"]`);
    await t.shot("home-week-04-last-week");

    // 4. The strip runs on: scrolled to its start, more weeks come in before
    const firstBefore = await page.$eval("#home-days .home-day", d => d.dataset.date);
    await page.evaluate(() => document.getElementById("home-days").scrollTo({ left: 0, behavior: "instant" }));
    await page.waitForFunction(f => document.querySelector("#home-days .home-day").dataset.date < f, { timeout: 3000 }, firstBefore).catch(() => {});
    const firstAfter = await page.$eval("#home-days .home-day", d => d.dataset.date);
    check("scrolled to the start: earlier weeks added", firstAfter < firstBefore && (await stripLeft()) > 0,
        `${firstBefore} → ${firstAfter}`);

    // Two weeks on from last week: next week, with its plan
    await t.scrollWeek(1);
    await weekShown(thisMon);
    await t.settle();
    s = await strip();
    check("a week on: this week again (no fetch needed)", s.days[0].date === thisMon, s.days[0].date);
    const nextMon = addDays(thisMon, 7);
    await t.scrollWeek(1);
    await weekShown(nextMon);
    await page.waitForSelector(`.home-day.in-week[data-date="${addDays(nextMon, 2)}"].planned`, { timeout: 5000 }).catch(() => {});
    await t.settle();
    s = await strip();
    check("another: next week", s.days[0].date === nextMon, s.days[0].date);
    check("next week's plan shows dashed", /\bplanned\b/.test(s.days[2].cls), s.days[2].cls);

    // 5. Today: back to this week, today selected
    await page.click("#home-today-btn");
    await t.settle();
    s = await strip();
    check("Today returns to this week with today selected",
        s.days[0].date === thisMon && /\bselected\b/.test(s.days.find(d => d.date === today).cls) && s.todayHere);
    check("this week's line is back", /^1 \/ 3 sessions done this week/.test(s.foot), s.foot);

    // 6. Leaving and coming back opens on today again
    await t.scrollWeek(-1);
    await t.settle();
    await page.click('#bottom-nav [data-tab="workouts"]');
    await t.settle();
    await page.click('#bottom-nav [data-tab="home"]');
    await page.waitForSelector(".home-day.in-week");
    s = await strip();
    check("Home reopens on today", s.days[0].date === thisMon && s.todayHere);
});
