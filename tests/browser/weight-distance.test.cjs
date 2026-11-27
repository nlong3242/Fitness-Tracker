/* Weight & distance sets (carries and sleds; config.js LOG_COLUMNS): a row
   has Kg, m and an optional time. Metres are sent as km, a set with no
   time saves without one and shows "–" there, last time's numbers are the
   hints, and the review, summary and History tab read "110 kg × 50 m". */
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
    const rows = ".exercise-card.active .set-input-row";
    const rowAt = async i => (await page.$$(rows))[i];
    const readRow = i => page.$$eval(rows, (rs, i) => {
        const r = rs[i];
        const box = c => r.querySelector(c);
        return {
            values: [".weight-input", ".metres-input", ".min-input", ".sec-input"].map(c => box(c).value),
            hints: [".weight-input", ".metres-input", ".min-input", ".sec-input"].map(c => box(c).placeholder),
            saved: r.classList.contains("saved"),
            weightDelta: r.querySelector('[data-col="weight"] .set-input-delta').textContent
        };
    }, i);
    const posted = () => page.waitForResponse(r => r.request().method() === "POST" && /\/sets\?exerciseId=/.test(r.url()),
        { timeout: 15000 });

    // 1. A row per set last time: Kg, m, min : sec, its numbers as hints
    check("a row per set last time", (await page.$$(rows)).length === 2, String((await page.$$(rows)).length));
    let row = await rowAt(0);
    const headers = await page.$$eval(".exercise-card.active .set-header-row .set-header-cell:not(.set-time-cell), .exercise-card.active .set-header-row .set-time-head",
        els => els.map(e => e.textContent.trim()));
    check("headings: Kg, m, min, sec", JSON.stringify(headers) === JSON.stringify(["Kg", "m", "min", "sec"]), headers.join(", "));
    let r = await readRow(0);
    check("hints are last time's 100 kg, 40 m, 0:45", JSON.stringify(r.hints) === JSON.stringify(["100", "40", "0", "45"]), r.hints.join(" "));

    // 2. Weight and metres alone save (the time is optional), metres as km
    let post = posted();
    await (await row.$(".weight-input")).type("110");
    await (await row.$(".metres-input")).type("40");
    await page.evaluate(() => document.activeElement.blur());
    let res = await post;
    let body = JSON.parse(res.request().postData());
    check("the server takes it", res.status() === 200 || res.status() === 201, res.status() + " " + await res.text());
    check("sent 110 kg, 0.04 km, no time", body.weight === 110 && body.distanceKm === 0.04 && body.durationSeconds === null
        && !("reps" in body), JSON.stringify(body));
    await page.waitForFunction(s => document.querySelector(s).classList.contains("saved"), {}, rows);
    await t.settle();
    r = await readRow(0);
    check("saved with no time: min and sec show –", r.saved && r.values[2] === "" && r.hints[2] === "–" && r.hints[3] === "–",
        JSON.stringify(r));
    check("weight is +10 on last time", r.weightDelta === "+10", r.weightDelta);
    await t.shot("weight-distance-01-row");

    // 3. With a time; last time's set 2 had none, so its time hints –
    row = await rowAt(1);
    r = await readRow(1);
    check("set 2 hints 100, 50, – : –", JSON.stringify(r.hints) === JSON.stringify(["100", "50", "–", "–"]), r.hints.join(" "));
    post = posted();
    await (await row.$(".weight-input")).type("110");
    await (await row.$(".metres-input")).type("50");
    await (await row.$(".sec-input")).type("50");
    await page.evaluate(() => document.activeElement.blur());
    body = JSON.parse((await post).request().postData());
    check("sent 110 kg, 0.05 km, 0:50", body.weight === 110 && body.distanceKm === 0.05 && body.durationSeconds === 50, JSON.stringify(body));
    await page.waitForFunction(s => [...document.querySelectorAll(s)].every(r => r.classList.contains("saved")), {}, rows);
    await t.settle();
    r = await readRow(1);
    check("a blank min shows 0 once saved", JSON.stringify(r.values) === JSON.stringify(["110", "50", "0", "50"]), r.values.join(" "));

    // 4. A reload shows the metres again
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector(".exercise-card.active .set-input-row.saved");
    await t.settle();
    const afterReload = [(await readRow(0)).values, (await readRow(1)).values];
    check("after a reload: 110 × 40 untimed, 110 × 50 in 0:50",
        JSON.stringify(afterReload) === JSON.stringify([["110", "40", "", ""], ["110", "50", "0", "50"]]), JSON.stringify(afterReload));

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
