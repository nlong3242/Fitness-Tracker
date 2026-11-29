/* The Calendar tab (views/calendar.js): the month in one card with a small
   square per workout, today picked to start with and its plans under the
   grid (Start, a ⋮ with Reschedule / Skip / Delete); tapping a day shows
   its plans instead. The day page lists the same rows by status. */
const { run } = require("./harness.cjs");

run({ prefix: "caltab", workoutName: "Cal Plan", exercises: 1 }, "#/home", async t => {
    const { page, check, workout } = t;
    const iso = d => d.toLocaleDateString("en-CA");
    const today = iso(new Date());
    const tomorrowDate = new Date(Date.now() + 86400000);
    const tomorrow = iso(tomorrowDate);

    // Today: Cal Plan planned, Cal Done done; tomorrow: Cal Plan planned.
    const done = await t.api("POST", "/workouts", { name: "Cal Done" });
    const ex = (await t.api("GET", `/workouts/${workout.id}/exercises`))[0];
    await t.api("POST", `/workouts/${done.id}/exercises/${ex.id}/link`);
    await t.api("POST", "/scheduled-workouts", { date: today, workoutId: workout.id });
    await t.api("POST", "/scheduled-workouts", { date: tomorrow, workoutId: workout.id });
    const s = await t.api("POST", `/workouts/${done.id}/sessions`);
    await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex.id}`, { weight: 40, reps: 10 });
    await t.api("POST", `/sessions/${s.id}/finish`);
    // As the app does after Finish (activeWorkout.js): a done entry on the day.
    await t.api("POST", "/scheduled-workouts", { date: today, workoutId: done.id, status: "COMPLETED", sessionId: s.id });

    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.click('#bottom-nav [data-tab="calendar"]');
    await page.waitForSelector("#cal-agenda .schedule-row");
    await page.waitForSelector(`.calendar-cell[data-date="${today}"] .schedule-dot`);
    await t.settle();

    const month = () => page.evaluate(() => ({
        title: document.querySelector(".tab-title").textContent,
        cards: document.querySelectorAll(".calendar-card .calendar-grid").length,
        weekdays: [...document.querySelectorAll(".calendar-weekdays > div")].map(d => d.textContent).join(""),
        selected: [...document.querySelectorAll(".calendar-cell.selected")].map(c => c.dataset.date),
        label: (document.querySelector("#cal-agenda .section-label") || {}).textContent || null,
        rows: [...document.querySelectorAll("#cal-agenda .schedule-row")].map(r => ({
            name: r.querySelector(".schedule-row-name").textContent.trim(),
            sub: (r.querySelector(".schedule-row-sub") || {}).textContent || null,
            start: r.querySelector('[data-action="start"]') ? r.querySelector('[data-action="start"]').textContent.trim() : null,
            status: (r.querySelector(".schedule-status") || {}).textContent || null,
            actions: r.querySelector(".more-btn") ? r.querySelector(".more-btn").dataset.actions : null
        })),
        add: !!document.getElementById("day-add"),
        fits: document.documentElement.scrollWidth <= 390
    }));
    let m = await month();
    const todayLabel = new Date().toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    check("the tab's title, the month in one card", m.title === "Calendar" && m.cards === 1 && m.weekdays === "MTWTFSS", JSON.stringify(m));
    check("today picked", m.selected.join() === today, m.selected.join());
    check("its plans under the grid", m.label.includes(`Today · ${todayLabel}`) && m.rows.length === 2, JSON.stringify(m.rows));
    const plan = m.rows.find(r => r.name === "Cal Plan");
    const doneRow = m.rows.find(r => r.name === "Cal Done");
    check("planned: ▶ Start, exercises, Reschedule / Skip / Delete in the ⋮",
        plan && plan.start === "Start" && plan.sub === "1 exercise" && plan.actions === "reschedule skip delete", JSON.stringify(plan));
    check("done: Done, its session, only Delete", doneRow && doneRow.status === "Done" && /Session 1 · 1 set/.test(doneRow.sub) && doneRow.actions === "delete",
        JSON.stringify(doneRow));
    const startLook = await page.$eval('#cal-agenda [data-action="start"]', b => ({ bg: getComputedStyle(b).backgroundColor, pink: getComputedStyle(document.documentElement).getPropertyValue("--accent-pink").trim() }));
    check("Start is pink, like the Workouts tab's", startLook.bg !== "rgba(0, 0, 0, 0)" && !/141|143/.test(startLook.bg), JSON.stringify(startLook));
    check("+ Plan a workout, fits at 390px", m.add && m.fits);
    check("today's plan opens its workout", await page.$eval("#cal-agenda .schedule-row.status-planned", r => r.dataset.clickTarget === "workout"));
    check("Today faded on this month with today picked", await page.$eval("#cal-today", b => b.classList.contains("here")));
    await t.shot("calendar-month");

    // Tomorrow: picked, its plan, no Start (a later day), still the month.
    await t.tap(`.calendar-cell[data-date="${tomorrow}"]`);
    await page.waitForFunction(d => document.querySelector(`.calendar-cell[data-date="${d}"]`)?.classList.contains("selected")
        && document.querySelector("#cal-agenda .schedule-row"), {}, tomorrow);
    await t.settle();
    m = await month();
    const tomorrowLabel = tomorrowDate.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    if (tomorrow.slice(0, 7) === today.slice(0, 7)) {
        check("a day tapped: picked, its plans under the grid", m.selected.join() === tomorrow && m.label === tomorrowLabel && m.rows.length === 1, JSON.stringify(m));
    }
    check("a later day: no Start", m.rows[0] && m.rows[0].start === null);
    check("another day picked: Today not faded", !(await page.$eval("#cal-today", b => b.classList.contains("here"))));
    // …and tapping it doesn't open the workout (its page has its own Start).
    check("a later day: the row doesn't open the workout",
        await page.$eval("#cal-agenda .schedule-row", r => !r.classList.contains("clickable")));
    await t.tap("#cal-agenda .schedule-row .schedule-row-name");
    await t.settle();
    check("…tapping it stays on the calendar", (await page.evaluate(() => location.hash)).startsWith("#/calendar/") && !(await page.$("#workout-back-btn")));
    check("still the month", /#\/calendar\/\d{4}-\d{2}$/.test(await page.evaluate(() => location.hash)));

    // ⋮ → Skip: skipped, the same day still picked.
    await page.click("#cal-agenda .schedule-row .more-btn");
    await page.waitForSelector(".action-menu-item");
    const items = await page.$$eval(".action-menu-item", b => b.map(x => x.textContent));
    check("the ⋮: Reschedule, Skip, Delete", items.join() === "Reschedule,Skip,Delete", items.join());
    await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent === "Skip").click());
    await page.waitForSelector(".modal-confirm");
    await t.settle();
    await page.click(".modal-confirm");
    await page.waitForFunction(() => document.querySelector("#cal-agenda .schedule-status")?.textContent === "Skipped");
    m = await month();
    check("Skip: skipped, the day still picked", m.selected.join() === tomorrow || tomorrow.slice(0, 7) !== today.slice(0, 7), m.selected.join());

    // The day page: by status, under a title.
    await page.evaluate(d => { location.hash = `#/calendar/${d}`; }, today);
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#day-schedules .schedule-row");
    await t.settle();
    const day = await page.evaluate(() => ({
        title: document.querySelector(".page-title").textContent.trim(),
        tag: !!document.querySelector(".day-detail-today-tag"),
        sections: [...document.querySelectorAll("#day-schedules .section-label")].map(l => l.textContent.replace(/\s+/g, " ").trim()),
        fits: document.documentElement.scrollWidth <= 390
    }));
    const weekday = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric" });
    check("day page: the weekday as its title, Today tag", day.title === weekday && day.tag, JSON.stringify(day));
    check("day page: Planned and Done sections", day.sections.join() === "Planned 1,Done 1", day.sections.join());
    check("day page: fits at 390px", day.fits);
    await t.shot("calendar-day");

    // Back: the month, that day picked.
    await page.click("#day-back");
    await page.waitForSelector(".calendar-grid");
    check("Back: the month with the day picked",
        (await page.$$eval(".calendar-cell.selected", c => c.map(x => x.dataset.date))).join() === today);
});
