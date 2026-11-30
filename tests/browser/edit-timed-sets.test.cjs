/* Editing a finished workout's timed sets (Weight & time, Weight &
   distance, Distance & time): the card shows each set as one line and
   "+ Add set"; a set opens the set timer's panel straight into typing
   (no Start, no 3-2-1), with one button, Save (Add set for a new one).
   Saved to the finished workout, as typed boxes were. */
const { run } = require("./harness.cjs");

run({ prefix: "edittimed", workoutName: "Unused", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const all = await t.api("GET", "/exercises");
    const pick = n => all.find(e => e.name === n);
    const [wp, carry, tread] = ["Weighted Plank", "Farmer's Carry", "Treadmill Run"].map(pick);
    check("Weighted Plank is Weight & time", wp.logType === "WEIGHT_TIME", wp.logType);
    const w = await t.api("POST", "/workouts", { name: "Conditioning" });
    for (const e of [wp, carry, tread]) await t.api("POST", `/workouts/${w.id}/exercises/${e.id}/link`);
    const done = async sets => {
        const s = await t.api("POST", `/workouts/${w.id}/sessions`, {});
        for (const [e, body] of sets) await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${e.id}`, body);
        await t.api("POST", `/sessions/${s.id}/finish`, {});
        return s;
    };
    await done([[wp, { weight: 20, durationSeconds: 45 }], [wp, { durationSeconds: 60 }],
                [carry, { weight: 100, distanceKm: 0.04, durationSeconds: 45 }], [tread, { distanceKm: 4.2, durationSeconds: 1502 }]]);
    const past = await done([[wp, { weight: 22.5, durationSeconds: 40 }], [wp, { durationSeconds: 50 }],
                             [carry, { weight: 110, distanceKm: 0.05 }], [tread, { distanceKm: 4.5, durationSeconds: 1450 }]]);

    const base = page.url().split("#")[0];
    const card = ".exercise-card.active";
    const text = sel => page.$eval(sel, e => e.textContent.replace(/\s+/g, " ").trim()).catch(() => null);
    const shown = sel => page.$eval(sel, e => !!e.getClientRects().length).catch(() => false);
    const shows = () => page.$$eval(`${card} .set-input-row.timed .set-timed-show`,
        bs => bs.filter(b => b.getClientRects().length).map(b => b.textContent));
    const open = async ex => {
        await page.goto(base + `#/workouts/${w.id}/sessions/${past.id}/edit?date=${past.date}&exercise=${ex.id}`,
            { waitUntil: "domcontentloaded" });
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await page.waitForSelector(`${card} .set-timed-show`);
        await t.settle();
    };
    const openSet = async i => {
        await page.$$eval(`${card} .set-input-row.saved .set-timed-show`, (b, i) => b[i].click(), i);
        await page.waitForSelector(".sheet-backdrop.open .st-sheet");
        await t.settle();
    };
    const retype = async (sel, value) => {
        await page.$eval(sel, e => { e.value = ""; });
        await page.type(sel, value);
    };

    // 1. The card: one line a set, + Add set, no boxes
    await open(wp);
    check("the card: 22.5 kg · 0:40 and 0:50", JSON.stringify(await shows()) === JSON.stringify(["22.5 kg · 0:40", "0:50"]),
        JSON.stringify(await shows()));
    check("+ Add set, no stopwatch", await text(`${card} .time-set-btn`) === "+ Add set"
        && !(await page.$(`${card} .time-set-btn svg`)));
    check("no boxes", !(await page.$$eval(`${card} .set-input`, els => els.some(e => e.getClientRects().length))));
    await t.shot("edit-timed-01-card");

    // 2. A set: straight to typing, Save; no Start, Redo or 3-2-1
    await openSet(0);
    check("the time to type, 0 : 40", await shown("#st-min") && await page.$eval("#st-min", e => e.value) === "0"
        && await page.$eval("#st-sec", e => e.value) === "40");
    check("the weight, 22.5", await page.$eval('.st-field input[data-key="w"]', e => e.value) === "22.5");
    check("only Save", await text("#st-actions") === "Save" && !(await shown("#st-start")) && !(await shown("#st-redo"))
        && !(await shown("#st-type")));
    check("compared with the time before: ▼ 0:05", await text("#st-line") === "▼ 0:05 on last time", await text("#st-line"));
    await t.shot("edit-timed-02-set");
    await retype("#st-sec", "55");
    await retype('.st-field input[data-key="w"]', "25");
    let put = page.waitForResponse(r => r.request().method() === "PUT" && /\/sets\/\d+/.test(r.url()), { timeout: 15000 });
    await page.click("#st-log");
    let body = JSON.parse((await put).request().postData());
    check("saved 25 kg, 0:55", body.weight === 25 && body.durationSeconds === 55, JSON.stringify(body));
    await t.settle();
    check("the card: 25 kg · 0:55", (await shows())[0] === "25 kg · 0:55", JSON.stringify(await shows()));
    check("no rest timer on a finished workout", !(await page.$("#rest-timer-btn.resting")));

    // 3. + Add set: empty, Add set
    await page.click(`${card} .time-set-btn`);
    await page.waitForSelector(".sheet-backdrop.open .st-sheet #st-min");
    await t.settle();
    check("a new set: Set 3, empty, Add set", await text(".st-sub") === "Set 3" && await page.$eval("#st-min", e => e.value) === ""
        && await text("#st-actions") === "Add set");
    await page.click("#st-log");
    check("no time: asks for one", await text("#st-error") === "Add a time first.", await text("#st-error"));
    await page.type("#st-min", "1");
    await page.type("#st-sec", "10");
    const post = page.waitForResponse(r => r.request().method() === "POST" && /\/sets\?exerciseId=/.test(r.url()), { timeout: 15000 });
    await page.click("#st-log");
    const added = await (await post).json();
    check("added to the finished workout: 1:10, no weight", added.sessionId === past.id && added.durationSeconds === 70
        && added.weight === 0, JSON.stringify(added));
    await t.settle();
    check("the card: three sets", JSON.stringify(await shows()) === JSON.stringify(["25 kg · 0:55", "0:50", "1:10"]),
        JSON.stringify(await shows()));
    check("+ Add set again", await text(`${card} .time-set-btn`) === "+ Add set");

    // 4. A carry with no time: weight and metres; add a time
    await open(carry);
    await openSet(0);
    check("carry: 110 kg, 50 m, no time", await page.$eval('.st-field input[data-key="w"]', e => e.value) === "110"
        && await page.$eval('.st-field input[data-key="mt"]', e => e.value) === "50"
        && await text("#st-line") === "No time · tap it to add one", await text("#st-line"));
    await page.click("#st-time");
    await page.waitForSelector("#st-min");
    await page.type("#st-sec", "48");
    put = page.waitForResponse(r => r.request().method() === "PUT" && /\/sets\/\d+/.test(r.url()), { timeout: 15000 });
    await page.click("#st-log");
    body = JSON.parse((await put).request().postData());
    check("carry saved with 0:48", body.weight === 110 && body.distanceKm === 0.05 && body.durationSeconds === 48, JSON.stringify(body));
    await t.settle();
    check("the card: 110 kg · 50 m · 0:48", (await shows())[0] === "110 kg · 50 m · 0:48", JSON.stringify(await shows()));

    // 5. A run: the distance changed
    await open(tread);
    await openSet(0);
    await retype('.st-field input[data-key="km"]', "4.8");
    put = page.waitForResponse(r => r.request().method() === "PUT" && /\/sets\/\d+/.test(r.url()), { timeout: 15000 });
    await page.click("#st-log");
    body = JSON.parse((await put).request().postData());
    check("run saved 4.8 km, 24:10", body.distanceKm === 4.8 && body.durationSeconds === 1450, JSON.stringify(body));
    await t.settle();
    check("the card: 4.8 km · 24:10", (await shows())[0] === "4.8 km · 24:10", JSON.stringify(await shows()));

    // 6. After a reload, as saved
    await open(wp);
    check("after a reload: as saved", JSON.stringify(await shows()) === JSON.stringify(["25 kg · 0:55", "0:50", "1:10"]),
        JSON.stringify(await shows()));
});
