/* The schedule sheets (components/scheduleSheets.js): up from the bottom,
   closed by a tap outside (no Cancel); days picked from a row of the next
   two weeks; a plain-words line; the button only once it can be pressed.
   A workout's Schedule (one day, then weekly), the Calendar's + Plan a
   workout, and Reschedule ("Move ..."). */
const { run } = require("./harness.cjs");

run({ prefix: "schsheet", workoutName: "Push Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const pull = await t.api("POST", "/workouts", { name: "Pull Day" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await t.settle();

    const iso = n => page.evaluate(n => {
        const d = new Date(); d.setDate(d.getDate() + n);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }, n);
    const today = await iso(0), d2 = await iso(2), d5 = await iso(5);
    const sheet = () => page.evaluate(() => {
        const s = document.querySelector(".sheet.sch-sheet");
        if (!s) return null;
        const go = s.querySelector(".sch-go");
        return {
            title: s.querySelector(".sheet-title").textContent.trim(),
            summary: s.querySelector("#sched-summary").textContent.trim(),
            button: go.textContent.trim(),
            ready: go.classList.contains("ready") && getComputedStyle(go).visibility === "visible",
            cancel: !!s.querySelector(".modal-cancel"),
            bottom: Math.round(innerHeight - s.getBoundingClientRect().bottom)
        };
    });
    const settled = () => t.waitFor(() => document.getAnimations().every(a => a.playState !== "running"));
    async function scheduleFromMenu() {
        await page.evaluate(() => document.querySelector(".workout-row .more-btn").click());
        await page.waitForSelector(".action-menu-item");
        await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent.trim() === "Schedule").click());
        await page.waitForSelector(".sheet-backdrop.open .sch-sheet");
        await settled();
    }
    const onDay = async (date, workoutId) => (await t.api("GET", `/scheduled-workouts/by-date/${date}`)).some(s => s.workoutId === workoutId);

    // 1. A workout's Schedule, one day.
    await scheduleFromMenu();
    let s = await sheet();
    check("a sheet from the bottom, no Cancel; nothing picked: no button", s && s.bottom === 0 && !s.cancel && !s.ready
        && s.title === "Schedule Push Day" && s.summary === "Pick a day", JSON.stringify(s));
    const days = await page.$$eval("#sched-strip .sch-day[data-date]", ds => ds.map(d => d.querySelector("small").textContent));
    check("the row of days: Today, Tmrw, then the next two weeks, then More",
        days.length === 14 && days[0] === "Today" && days[1] === "Tmrw" && !!(await page.$("#sched-strip .sch-more")), days.join(","));
    const d14 = await iso(14), d20 = await iso(20);
    check("More's picker starts on the first day after the row, not today",
        await page.$eval("#sched-strip .sch-more input", i => i.value) === d14);
    await page.$eval("#sched-strip .sch-more input", (i, v) => { i.value = v; i.dispatchEvent(new Event("change")); }, d20);
    await settled();
    const more = await page.$eval("#sched-strip .sch-more", m => ({ on: m.classList.contains("on"), day: m.querySelector("span").textContent,
        value: m.querySelector("input").value }));
    s = await sheet();
    check("a later day from More: More shows it, lit; the picker keeps it", more.on && more.day === String(Number(d20.slice(8)))
        && more.value === d20 && s.ready, JSON.stringify({ more, s }));
    const sideways = await page.evaluate(() => {
        const body = document.querySelector(".sch-sheet .sheet-body"), strip = document.getElementById("sched-strip");
        body.scrollLeft = 50;
        strip.scrollLeft = 50;
        const r = { body: body.scrollLeft, bodyWider: body.scrollWidth > body.clientWidth, strip: strip.scrollLeft };
        strip.scrollLeft = 0;
        return r;
    });
    check("only the row of days moves sideways, not the sheet", sideways.body === 0 && !sideways.bodyWider && sideways.strip > 0,
        JSON.stringify(sideways));
    await page.click(`#sched-strip .sch-day[data-date="${d2}"]`);
    await settled();
    s = await sheet();
    check("a day picked: it lights up, the line says it, the button shows",
        s.ready && s.button === "Schedule" && s.summary.startsWith("Push Day on ")
        && await page.$eval(`#sched-strip [data-date="${d2}"]`, d => d.classList.contains("on")), JSON.stringify(s));
    await t.shot("schedule-sheet-once");
    await page.click("#sched-save");
    await page.waitForFunction(() => !document.querySelector(".sch-sheet"));
    check("scheduled on that day", await onDay(d2, workout.id));

    // 2. Weekly, closed by a tap outside, then saved.
    await t.settle();
    await page.evaluate(() => document.querySelector('#bottom-nav [data-tab="workouts"]').click());
    await page.waitForSelector(".workout-row .more-btn");
    await t.settle();
    await scheduleFromMenu();
    await page.click('[data-repeat="weekly"]');
    await settled();
    s = await sheet();
    const weekly = await page.evaluate(() => ({
        strip: document.getElementById("sched-day-field").hidden,
        notes: document.getElementById("sched-notes-field").hidden,
        starts: document.getElementById("sched-start-text").textContent,
        ends: document.getElementById("sched-end-text").textContent
    }));
    check("Weekly: no row of days or note; Starts Today, Ends Never; no button until days are picked",
        weekly.strip && weekly.notes && weekly.starts === "Today" && weekly.ends === "Never" && !s.ready && s.summary === "Pick the days",
        JSON.stringify({ weekly, s }));
    await page.click('.sch-dot[data-day="1"]');
    await page.click('.sch-dot[data-day="3"]');
    await settled();
    s = await sheet();
    check("Tue and Thu: Every Tue & Thu, from today; Set repeat", s.ready && s.button === "Set repeat"
        && s.summary === "Every Tue & Thu, from today", JSON.stringify(s));
    await page.click('[data-repeat="every"]');
    await page.type("#sched-every-days", "3");
    await settled();
    s = await sheet();
    check("Every few days: Every 3 days, from today", s.ready && s.summary === "Every 3 days, from today", s.summary);
    await page.click('[data-repeat="weekly"]');
    await settled();
    await t.shot("schedule-sheet-weekly");
    await page.mouse.click(10, 10);   // the dimmed page
    await page.waitForFunction(() => !document.querySelector(".sch-sheet"));
    check("a tap outside closes it, nothing saved", !(await t.api("GET", `/workouts/${workout.id}/repeat?today=${today}`).catch(() => null)));
    await scheduleFromMenu();
    await page.click('[data-repeat="weekly"]');
    await page.click('.sch-dot[data-day="1"]');
    await page.click('.sch-dot[data-day="3"]');
    await settled();
    await page.click("#sched-save");
    await page.waitForFunction(() => !document.querySelector(".sch-sheet"));
    const rule = await t.api("GET", `/workouts/${workout.id}/repeat?today=${today}`).catch(() => null);
    check("the repeat is saved: Tue and Thu", rule && rule.weekdays === 10, JSON.stringify(rule));

    // 3. The Calendar's + Plan a workout, today.
    await t.settle();
    await page.evaluate(() => document.querySelector('#bottom-nav [data-tab="calendar"]').click());
    await page.waitForSelector(".calendar-cell.today");
    await t.settle();
    await page.click(".calendar-cell.today");
    await t.settle();
    await t.tap("#day-add");   // (once it's on screen, not mid-way in)
    await page.waitForSelector(".sheet-backdrop.open .sch-sheet");
    await settled();
    s = await sheet();
    const rows = await page.$$eval(".sch-choice", rs => rs.map(r => r.textContent.replace(/\s+/g, " ").trim()));
    check("Plan a workout: the workouts with when last done, + Create new workout; no button yet",
        s.title === "Plan a workout" && rows.some(r => /^Pull Day\s*Never done$/.test(r)) && !s.ready
        && !!(await page.$("#sched-create")), JSON.stringify({ rows, s }));
    await page.click(`.sch-choice[data-workout-id="${pull.id}"]`);
    await settled();
    s = await sheet();
    check("one picked: lit, the line, Schedule", s.ready && s.summary.startsWith("Pull Day on ")
        && await page.$eval(`.sch-choice[data-workout-id="${pull.id}"]`, r => r.classList.contains("on")), JSON.stringify(s));
    await t.shot("schedule-sheet-calendar");
    await page.click("#sched-save");
    await page.waitForFunction(() => !document.querySelector(".sch-sheet"));
    await t.settle();
    check("planned today", await onDay(today, pull.id));

    // 4. Reschedule it: Move Pull Day.
    await page.waitForFunction(() => [...document.querySelectorAll(".schedule-row")].some(r => r.textContent.includes("Pull Day")));
    await page.evaluate(() => [...document.querySelectorAll(".schedule-row")].find(r => r.textContent.includes("Pull Day")).querySelector(".more-btn").click());
    await page.waitForSelector(".action-menu-item");
    await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent.trim() === "Reschedule").click());
    await page.waitForSelector(".sheet-backdrop.open .sch-sheet");
    await settled();
    s = await sheet();
    check("Move Pull Day: today marked as where it is; no button yet", s.title === "Move Pull Day" && !s.ready
        && await page.$eval(`#resched-strip [data-date="${today}"]`, d => d.classList.contains("was")), JSON.stringify(s));
    await page.click(`#resched-strip .sch-day[data-date="${d5}"]`);
    await settled();
    s = await sheet();
    check("a new day: from → to, Move", s.ready && s.button === "Move" && s.summary.includes("→"), JSON.stringify(s));
    await t.shot("schedule-sheet-move");
    await page.click("#resched-save");
    await page.waitForFunction(() => !document.querySelector(".sch-sheet"));
    check("moved", await onDay(d5, pull.id) && !(await onDay(today, pull.id)));
});
