/* Weight & distance sets (carries and sleds; config.js LOG_COLUMNS): Kg,
   m and an optional time, logged live in the set timer's panel (the
   weight before Start, the metres after Stop, or without the timer).
   Metres are sent as km, a set with no time saves without one, and the
   review, summary and History tab read "110 kg × 50 m". */
const { run } = require("./harness.cjs");

run({ prefix: "carry", workoutName: "Carry Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    // The workout is just the Farmer's Carry.
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const carry = (await t.api("GET", "/exercises")).find(e => e.name === "Farmer's Carry");
    check("Farmer's Carry is logged as weight & distance", carry && carry.logType === "WEIGHT_DISTANCE", carry && carry.logType);
    await t.api("DELETE", `/workouts/${workout.id}/exercises/${bench.id}`);
    await t.api("POST", `/workouts/${workout.id}/exercises/${carry.id}/link`);

    // Last time: 100 kg × 40 m in 0:45, then 100 kg × 50 m untimed.
    const before = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
    await t.api("POST", `/sessions/${before.id}/sets?exerciseId=${carry.id}`, { weight: 100, distanceKm: 0.04, durationSeconds: 45 });
    await t.api("POST", `/sessions/${before.id}/sets?exerciseId=${carry.id}`, { weight: 100, distanceKm: 0.05 });
    await t.api("POST", `/sessions/${before.id}/finish`, {});

    // The page may have seen that session in progress; start from the server.
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await t.settle();
    await t.startWorkout();
    await t.settle();
    // A carry is timed in the set timer's panel (setTimer.js): the weight
    // before Start, the metres after Stop; the time can be left out.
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
    const field = key => `.st-sheet .st-field input[data-key="${key}"]`;

    // 1. The panel: last time's set, the weight first
    check("the card: Time set 1, no boxes", await text(`${card} .time-set-btn`) === "Time set 1"
        && !(await page.$$eval(`${card} .set-input`, els => els.some(e => e.getClientRects().length))));
    await openPanel();
    check("last time 0:45 · 100 kg · 40 m", await text("#st-line") === "Last time 0:45 · 100 kg · 40 m", await text("#st-line"));
    check("the weight before Start, not the metres", await shown(field("w")) && !(await shown(field("mt"))));
    check("Log without the timer (the time is optional)", await text("#st-type") === "Log without the timer", await text("#st-type"));

    // 2. Weight and metres alone save (no time), metres as km
    await page.type(field("w"), "110");
    await page.click("#st-type");
    await t.settle();
    check("without the timer: no time, the metres to fill", await text("#st-line") === "No time · tap it to add one"
        && await shown(field("mt")), await text("#st-line"));
    await page.type(field("mt"), "40");
    let post = posted();
    await page.click("#st-log");
    let res = await post;
    let body = JSON.parse(res.request().postData());
    check("the server takes it", res.status() === 200 || res.status() === 201, res.status() + " " + await res.text());
    check("sent 110 kg, 0.04 km, no time", body.weight === 110 && body.distanceKm === 0.04 && body.durationSeconds === null
        && !("reps" in body), JSON.stringify(body));
    await page.waitForSelector(`${card} .set-input-row.timed.saved`);
    await t.settle();
    check("the card: 110 kg · 40 m · no time", JSON.stringify(await shows()) === JSON.stringify(["110 kg · 40 m · no time"]),
        JSON.stringify(await shows()));
    await t.shot("weight-distance-01-row");

    // 3. Timed; last time's set 2 had no time
    await t.clock.install();
    await openPanel();
    check("set 2: last time 100 kg · 50 m", await text("#st-line") === "Last time 100 kg · 50 m", await text("#st-line"));
    await page.click("#st-start");
    check("no weight: asks for it first", await text("#st-error") === "Add the weight first.", await text("#st-error"));
    await page.type(field("w"), "110");
    await page.click("#st-start");
    await t.clock.tick(3000);
    await t.clock.tick(50000);
    await page.waitForFunction(() => document.getElementById("st-time").textContent === "0:50", { timeout: 5000 });
    await page.click("#st-stop");
    await t.settle();
    await page.type(field("mt"), "50");
    post = posted();
    await page.click("#st-log");
    body = JSON.parse((await post).request().postData());
    check("sent 110 kg, 0.05 km, 0:50", body.weight === 110 && body.distanceKm === 0.05 && body.durationSeconds === 50, JSON.stringify(body));
    await page.waitForFunction(s => document.querySelectorAll(s).length === 2, {}, `${card} .set-input-row.timed.saved`);
    await t.settle();

    // 4. A reload shows both again
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector(`${card} .set-input-row.saved`);
    await t.settle();
    check("after a reload: 110 × 40 untimed, 110 × 50 in 0:50",
        JSON.stringify(await shows()) === JSON.stringify(["110 kg · 40 m · no time", "110 kg · 50 m · 0:50"]), JSON.stringify(await shows()));

    // 5. The review: Best 110 kg × 50 m
    await t.toReview();
    await page.waitForSelector("#finish-rows .finish-row");
    const sub = await page.$eval(".finish-row-sub", e => e.textContent);
    check("the review says Best 110 kg × 50 m", sub === "Best 110 kg × 50 m", sub);

    // 6. The summary: Weight, Distance (m), Time columns; – for no time
    await page.click("#summary-finish-btn");
    await page.waitForFunction(() => /\/sessions\/\d+/.test(location.hash) && !document.getElementById("summary-finish-btn"),
        { timeout: 15000 });
    await page.waitForSelector(".summary-set-row");
    await t.settle();
    const table = await page.$$eval(".summary-set-header, .summary-set-row", els => els.map(e =>
        [...e.children].slice(1).map(c => (c.firstChild ? c.firstChild.textContent : c.textContent).trim())));
    const heads = await page.$eval(".summary-set-header", e => [...e.children].slice(1).map(c => c.textContent.replace(/\s+/g, " ").trim()));
    check("summary heads Weight (kg), Distance (m), Time", heads.join("|") === "Weight (kg)|Distance (m)|Time", heads.join("|"));
    check("summary rows 110 · 40 · – and 110 · 50 · 0:50",
        JSON.stringify(table.slice(1)) === JSON.stringify([["110", "40", "–"], ["110", "50", "0:50"]]), JSON.stringify(table.slice(1)));
    await t.shot("weight-distance-02-summary");

    // 7. The History tab: Best set 110 kg × 50 m in 0:50, sets in kg × m
    await page.goto(page.url().split("#")[0] + `#/exercises/${carry.id}/history`, { waitUntil: "domcontentloaded" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector(".exh-record");
    await t.settle();
    const rec = await page.$eval(".exh-record", e => ({
        label: e.querySelector(".exh-record-label").textContent,
        value: e.querySelector(".exh-record-value").textContent,
        sub: e.querySelector(".exh-record-sub").textContent
    }));
    check("Best set 110 kg × 50 m, 0:50", rec.label === "Best set" && rec.value === "110 kg × 50 m" && rec.sub.startsWith("0:50 · "),
        JSON.stringify(rec));
    const sets = await page.$$eval(".exh-set", els => els.map(e => e.textContent.replace("★", "").trim()));
    check("history sets read kg × m (· time)", sets.slice(0, 2).join(" | ") === "110 kg × 40 m | 110 kg × 50 m · 0:50", sets.join(" | "));
    await t.shot("weight-distance-03-history");
});
