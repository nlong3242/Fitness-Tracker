/* Weight & time sets (weighted holds; config.js LOG_COLUMNS): a time and
   an optional weight, logged live in the set timer's panel (the weight
   before Start). No weight saves as 0 kg and reads as a bodyweight hold:
   "0:50", not "0 kg · 0:50". The review, summary and History tab read
   "20 kg × 0:45"; the Best set is the heaviest, then the longest. */
const { run } = require("./harness.cjs");

run({ prefix: "hold", workoutName: "Hold Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const hold = await t.api("POST", "/exercises", { name: "Zz Weighted Hold", category: "CORE", logType: "WEIGHT_TIME" });
    check("made as Weight & time", hold.logType === "WEIGHT_TIME", hold.logType);
    await t.api("DELETE", `/workouts/${workout.id}/exercises/${bench.id}`);
    await t.api("POST", `/workouts/${workout.id}/exercises/${hold.id}/link`);

    // Last time: 20 kg for 0:45, then 1:00 with no weight.
    const before = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
    await t.api("POST", `/sessions/${before.id}/sets?exerciseId=${hold.id}`, { weight: 20, durationSeconds: 45 });
    const bare = await t.api("POST", `/sessions/${before.id}/sets?exerciseId=${hold.id}`, { durationSeconds: 60 });
    check("no weight is kept as 0 kg", bare.weight === 0, JSON.stringify(bare));
    await t.api("POST", `/sessions/${before.id}/finish`, {});

    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await t.settle();
    await t.startWorkout();
    await t.settle();
    await t.clock.install();

    const card = ".exercise-card.active";
    const text = sel => page.$eval(sel, e => e.textContent.replace(/\s+/g, " ").trim()).catch(() => null);
    const shown = sel => page.$eval(sel, e => !!e.getClientRects().length).catch(() => false);
    const shows = () => page.$$eval(`${card} .set-input-row.timed .set-timed-show`,
        bs => bs.filter(b => b.getClientRects().length).map(b => b.textContent));
    const posted = () => page.waitForResponse(r => r.request().method() === "POST" && /\/sets\?exerciseId=/.test(r.url()),
        { timeout: 15000 });
    const openPanel = async () => {
        await page.click(`${card} .time-set-btn`);
        await page.waitForSelector(".sheet-backdrop.open .st-sheet");
        await t.settle();
    };
    const timeIt = async seconds => {
        await page.click("#st-start");
        await t.clock.tick(3000);
        await t.clock.tick(seconds * 1000);
        await page.waitForFunction(s => document.getElementById("st-time").textContent === s, { timeout: 5000 },
            `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);
        await page.click("#st-stop");
        await t.settle();
    };
    const weight = '.st-sheet .st-field input[data-key="w"]';

    // 1. The panel: the weight first, optional; last time 0:45 · 20 kg
    check("the card: Time set 1", await text(`${card} .time-set-btn`) === "Time set 1");
    await openPanel();
    check("last time 0:45 · 20 kg", await text("#st-line") === "Last time 0:45 · 20 kg", await text("#st-line"));
    check("Weight (optional) before Start", await shown(weight)
        && await text('.st-field[data-key="w"] .st-field-label') === "Weight (optional)");
    check("Type a time instead (the time isn't optional)", await text("#st-type") === "Type a time instead");
    await page.type(weight, "22.5");
    await t.shot("weight-time-01-ready");

    // 2. Timed with a weight
    await timeIt(40);
    let post = posted();
    await page.click("#st-log");
    let body = JSON.parse((await post).request().postData());
    check("sent 22.5 kg, 0:40", body.weight === 22.5 && body.durationSeconds === 40 && !("distanceKm" in body), JSON.stringify(body));
    await page.waitForSelector(`${card} .set-input-row.timed.saved`);
    await t.settle();
    check("the card: 22.5 kg · 0:40", JSON.stringify(await shows()) === JSON.stringify(["22.5 kg · 0:40"]), JSON.stringify(await shows()));

    // 3. Timed with no weight: Start doesn't ask for one; last time had none
    await openPanel();
    check("set 2: last time 1:00, no weight", await text("#st-line") === "Last time 1:00", await text("#st-line"));
    await timeIt(50);
    check("Stop: no error", !(await shown("#st-error")));
    post = posted();
    await page.click("#st-log");
    body = JSON.parse((await post).request().postData());
    check("sent 0 kg (bodyweight), 0:50", body.weight === 0 && body.durationSeconds === 50, JSON.stringify(body));
    await page.waitForFunction(s => document.querySelectorAll(s).length === 2, {}, `${card} .set-input-row.timed.saved`);
    await t.settle();
    check("the card: 0:50, no 0 kg", JSON.stringify(await shows()) === JSON.stringify(["22.5 kg · 0:40", "0:50"]), JSON.stringify(await shows()));
    await t.shot("weight-time-02-card");

    // 4. A reload, and the bodyweight set opens with an empty weight
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector(`${card} .set-input-row.saved`);
    await t.settle();
    check("after a reload: the same", JSON.stringify(await shows()) === JSON.stringify(["22.5 kg · 0:40", "0:50"]), JSON.stringify(await shows()));
    await page.$$eval(`${card} .set-input-row.timed.saved .set-timed-show`, bs => bs[1].click());
    await page.waitForSelector(".sheet-backdrop.open .st-sheet");
    await t.settle();
    check("the bodyweight set: weight empty, 0:50", await page.$eval(weight, i => i.value) === "" && await text("#st-time") === "0:50");
    await page.click(".st-sheet .sheet-handle");
    await t.settle();

    // 5. The review: Best 22.5 kg × 0:40 (the heaviest beats the longest)
    await t.toReview();
    await page.waitForSelector("#finish-rows .finish-row");
    const sub = await page.$eval(".finish-row-sub", e => e.textContent);
    check("the review says Best 22.5 kg × 0:40", sub === "Best 22.5 kg × 0:40", sub);

    // 6. The summary: Weight, Time; – for no weight
    await page.click("#summary-finish-btn");
    await page.waitForFunction(() => /\/sessions\/\d+/.test(location.hash) && !document.getElementById("summary-finish-btn"),
        { timeout: 15000 });
    await page.waitForSelector(".summary-set-row");
    await t.settle();
    const table = await page.$$eval(".summary-set-row", els => els.map(e =>
        [...e.children].slice(1).map(c => (c.firstChild ? c.firstChild.textContent : c.textContent).trim())));
    const heads = await page.$eval(".summary-set-header", e => [...e.children].slice(1).map(c => c.textContent.replace(/\s+/g, " ").trim()));
    check("summary heads Weight (kg), Time", heads.join("|") === "Weight (kg)|Time", heads.join("|"));
    check("summary rows 22.5 · 0:40 and – · 0:50", JSON.stringify(table) === JSON.stringify([["22.5", "0:40"], ["–", "0:50"]]),
        JSON.stringify(table));
    await t.shot("weight-time-03-summary");

    // 7. The History tab: Best set 22.5 kg × 0:40; sets kg × time or the time alone
    await page.goto(page.url().split("#")[0] + `#/exercises/${hold.id}/history`, { waitUntil: "domcontentloaded" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector(".exh-record");
    await t.settle();
    const rec = await page.$eval(".exh-record", e => ({
        label: e.querySelector(".exh-record-label").textContent,
        value: e.querySelector(".exh-record-value").textContent
    }));
    check("Best set 22.5 kg × 0:40", rec.label === "Best set" && rec.value === "22.5 kg × 0:40", JSON.stringify(rec));
    const sets = await page.$$eval(".exh-set", els => els.map(e => e.textContent.replace("★", "").trim()));
    check("history sets read kg × time, or the time", sets.join(" | ") === "22.5 kg × 0:40 | 0:50 | 20 kg × 0:45 | 1:00", sets.join(" | "));
    await t.shot("weight-time-04-history");

    // 8. The exercise form offers Weight & time
    const options = await t.api("GET", "/exercises").then(() => page.evaluate(async () =>
        (await import("/src/config.js")).LOG_TYPES.map(o => o.label)));
    check("the type list has Weight & time", options.includes("Weight & time"), options.join(", "));
});
