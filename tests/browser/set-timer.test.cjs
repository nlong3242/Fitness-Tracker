/* The set timer (components/setTimer.js) on a live workout's timed
   exercises: no boxes on the card, "⏱ Time set n" opens the panel; Start
   counts in 3, 2, 1 (full screen, and a rest stops), then the dial counts
   up toward last time's time; the panel can't be closed while it counts;
   a reload comes back to it; Stop, a typed correction (tap the time), Log
   set: the set is saved, rest starts, and the next "Time set" follows.
   A logged set's row opens it to change it; "Type a time instead" skips
   the timer; a run asks for its distance after Stop. */
const { run } = require("./harness.cjs");

run({ prefix: "settimer", workoutName: "Unused", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const all = await t.api("GET", "/exercises");
    const pick = n => all.find(e => e.name === n);
    const plank = pick("Hollow Body Hold");   // a Time hold
    const tread = pick("Treadmill Run");
    check("Hollow Body Hold is Time, Treadmill Run is Distance & time", plank.logType === "TIME" && tread.logType === "DISTANCE_TIME");
    const core = await t.api("POST", "/workouts", { name: "Core" });
    for (const e of [plank, tread]) await t.api("POST", `/workouts/${core.id}/exercises/${e.id}/link`);
    // Last time: Plank 0:45, 0:50, 0:40; the run 25:02 over 4.2 km.
    const before = await t.api("POST", `/workouts/${core.id}/sessions`, {});
    for (const d of [45, 50, 40]) await t.api("POST", `/sessions/${before.id}/sets?exerciseId=${plank.id}`, { durationSeconds: d });
    await t.api("POST", `/sessions/${before.id}/sets?exerciseId=${tread.id}`, { durationSeconds: 1502, distanceKm: 4.2 });
    await t.api("POST", `/sessions/${before.id}/finish`, {});

    const reloadAt = async hash => {
        if (hash) await page.evaluate(h => { location.hash = h; }, hash);
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await t.settle();
    };
    await reloadAt(`#/workouts/${core.id}`);
    await page.waitForSelector("#workout-start-btn");
    await page.click("#workout-start-btn");
    await page.waitForSelector(".exercise-card.active .time-set-btn");
    await t.settle();
    await t.clock.install();

    const card = ".exercise-card.active";
    const text = sel => page.$eval(sel, e => e.textContent.replace(/\s+/g, " ").trim()).catch(() => null);
    const shown = sel => page.$eval(sel, e => !!e.getClientRects().length).catch(() => false);
    const dial = () => text(".st-sheet #st-time");
    const line = () => text(".st-sheet #st-line");
    const sheetOpen = () => page.$eval(".sheet-backdrop.open .st-sheet", () => true).catch(() => false);
    // After a tick the timers redraw on their own 250-500 ms interval (real
    // time, see harness fakeClock), so give them one.
    const tick = async ms => { await t.clock.tick(ms); await new Promise(r => setTimeout(r, 400)); };

    // 1. The card: no boxes, no headings, Time set 1
    check("card: no set boxes or headings show",
        !(await page.$$eval(`${card} .set-input, ${card} .set-header-row, ${card} .set-input-row`, els => els.some(e => e.getClientRects().length))));
    check("card: ⏱ Time set 1", await text(`${card} .time-set-btn`) === "Time set 1", await text(`${card} .time-set-btn`));
    await t.shot("set-timer-01-card");

    // 2. The panel: ready
    await page.click(`${card} .time-set-btn`);
    await page.waitForSelector(".sheet-backdrop.open .st-sheet");
    await t.settle();
    check("panel: Hollow Body Hold, Set 1, 0:00, last time 0:45",
        await text(".st-title") === "Hollow Body Hold" && await text(".st-sub") === "Set 1" && await dial() === "0:00"
        && await line() === "Last time 0:45", [await text(".st-sub"), await dial(), await line()].join(" | "));
    check("panel: Start and Type a time instead", await shown("#st-start") && await shown("#st-type"));
    await t.shot("set-timer-02-ready");

    // 3. Start: 3, 2, 1 full screen, then counting
    await page.click("#st-start");
    await page.waitForSelector(".st-lead");
    check("Start: Get ready 3", await text(".st-lead-n") === "3" && await text(".st-lead-title") === "Get ready");
    await t.shot("set-timer-03-lead");
    await tick(1000);
    check("…then 2", await text(".st-lead-n") === "2", await text(".st-lead-n"));
    await tick(2000);
    check("…then counting, the 3-2-1 gone", !(await page.$(".st-lead")) && await shown("#st-stop") && await dial() === "0:00",
        await dial());
    await tick(30000);
    check("30 s in: 0:30, 0:15 to beat last time", await dial() === "0:30" && await line() === "0:15 to beat last time",
        `${await dial()} | ${await line()}`);
    await t.shot("set-timer-04-running");
    await page.mouse.click(195, 40); // the dimmed page, above the sheet
    await page.keyboard.press("Escape");
    await t.settle();
    check("can't be closed while counting", await sheetOpen());

    // 4. A reload comes back to it, still counting
    await reloadAt();
    await page.waitForSelector(".sheet-backdrop.open .st-sheet #st-stop", { timeout: 10000 });
    await tick(20000);
    check("reloaded: still counting, 0:50 → ▲ past last time", await dial() === "0:51" || await dial() === "0:50", await dial());
    await tick(3000);
    check("past last time: green, ▲ on last time", /^▲ 0:0\d on last time$/.test(await line())
        && await page.$eval("#st-dial", d => d.classList.contains("ahead")), await line());
    await t.shot("set-timer-05-ahead");

    // 5. Stop, correct the time by tapping it, Log set
    await page.click("#st-stop");
    await t.settle();
    const stopped = await dial();
    check("Stop: the time stays, Redo and Log set", /^0:5\d$/.test(stopped) && await shown("#st-redo") && await text("#st-log") === "Log set", stopped);
    await page.click("#st-time");
    await page.waitForSelector("#st-min");
    await page.$eval("#st-min", e => { e.value = ""; });
    await page.$eval("#st-sec", e => { e.value = ""; });
    await page.type("#st-min", "0");
    await page.type("#st-sec", "48");
    check("typed 0:48: ▲ 0:03 on last time", await line() === "▲ 0:03 on last time", await line());
    await t.shot("set-timer-06-stopped");
    const posted = t.response("POST", /\/sets\?exerciseId=/);
    await page.click("#st-log");
    const first = await (await posted).json();
    check("saved: 0:48", first.durationSeconds === 48, JSON.stringify(first));
    await t.settle();
    check("logged: the panel closes", !(await sheetOpen()));
    check("the card shows 0:48, logged", await text(`${card} .set-input-row.timed.saved .set-timed-show`) === "0:48");
    check("rest started", await page.$eval("#rest-timer-btn", b => b.classList.contains("resting")));
    check("next: Time set 2", await text(`${card} .time-set-btn`) === "Time set 2", await text(`${card} .time-set-btn`));
    await t.shot("set-timer-07-logged");

    // 6. A logged set opens to be changed
    await page.click(`${card} .set-input-row.timed.saved .set-timed-show`);
    await page.waitForSelector(".sheet-backdrop.open .st-sheet");
    await t.settle();
    check("logged set: its time, Save", await dial() === "0:48" && await text("#st-log") === "Save", await dial());
    await page.click(".st-sheet .sheet-handle");
    await t.settle();

    // 7. Starting the next set ends the rest; Type a time instead
    await page.click(`${card} .time-set-btn`);
    await page.waitForSelector(".sheet-backdrop.open .st-sheet #st-type");
    await t.settle();
    check("set 2: last time 0:50", await text(".st-sub") === "Set 2" && await line() === "Last time 0:50", await line());
    await page.click("#st-start");
    await page.waitForSelector(".st-lead");
    check("Start ends the rest", !(await page.$eval("#rest-timer-btn", b => b.classList.contains("resting"))));
    await page.click("#st-lead-cancel");
    await t.settle();
    check("Cancel: back to ready", !(await page.$(".st-lead")) && await shown("#st-start"));
    await page.click("#st-type");
    await page.waitForSelector("#st-min");
    await page.click("#st-log");
    check("no time typed: asks for one", await text("#st-error") === "Add a time first.", await text("#st-error"));
    await page.type("#st-min", "1");
    await page.type("#st-sec", "5");
    const posted2 = t.response("POST", /\/sets\?exerciseId=/);
    await page.click("#st-log");
    check("saved: 1:05", (await (await posted2).json()).durationSeconds === 65);
    await t.settle();
    check("typed 1:05 logged", await page.$$eval(`${card} .set-input-row.timed.saved .set-timed-show`, b => b.map(x => x.textContent).join(",")) === "0:48,1:05");

    // 8. A run: the distance after Stop
    await page.click("#exercise-nav-next");
    await page.waitForSelector(".exercise-card.active .time-set-btn");
    await t.settle();
    await page.click(".exercise-card.active .time-set-btn");
    await page.waitForSelector(".sheet-backdrop.open .st-sheet");
    await t.settle();
    check("run: last time 25:02 · 4.2 km", await line() === "Last time 25:02 · 4.2 km", await line());
    check("run: no distance box before Start", !(await shown('.st-field[data-key="km"]')));
    await page.click("#st-start");
    await tick(3000);
    await tick(24 * 60000 + 10000);
    check("24:10 in", await dial() === "24:10", await dial());
    await page.click("#st-stop");
    await t.settle();
    check("Stop: the distance box", await shown('.st-field[data-key="km"]'));
    await page.type('.st-field input[data-key="km"]', "4.5");
    await t.shot("set-timer-08-run");
    const posted3 = t.response("POST", /\/sets\?exerciseId=/);
    await page.click("#st-log");
    const runSet = await (await posted3).json();
    check("run saved: 24:10 over 4.5 km", runSet.durationSeconds === 1450 && runSet.distanceKm === 4.5, JSON.stringify(runSet));
    await t.settle();
    check("the card shows 4.5 km · 24:10", await text(".exercise-card.active .set-input-row.timed.saved .set-timed-show") === "4.5 km · 24:10");

    // 9. The sheet's label is the exercise's name as typed: a quote in it
    // stays in the aria-label, not breaking out of it.
    const labels = await page.evaluate(async () => {
        const { openSheet } = await import("/src/components/sheet.js");
        const h = openSheet({ label: 'Time My "Hold" <b>', html: "" });
        const got = [h.sheet.getAttribute("aria-label"), h.sheet.querySelector(".sheet-handle").getAttribute("aria-label"),
            h.sheet.attributes.length, h.sheet.querySelectorAll("b").length];
        h.close();
        return got;
    });
    check("sheet: a name with quotes is kept whole in its aria-labels",
        labels[0] === 'Time My "Hold" <b>' && labels[1] === 'Close time my "hold" <b>' && labels[2] === 3 && labels[3] === 0,
        JSON.stringify(labels));
});
