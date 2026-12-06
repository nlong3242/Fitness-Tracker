/* RIR (reps in reserve) on rep sets (config.js LOG_COLUMNS "rir",
   components/setInputRow.js): a narrow RIR box after reps, optional, 0 to
   10, "–" when blank; last time's RIR is its hint. The summary has a RIR
   column ("–" for none); the finish review's best set and the exercise's
   history say "· RIR n". */
const { run } = require("./harness.cjs");

run({ prefix: "rir", workoutName: "RIR Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    // Last time: set 1 with RIR 3, set 2 without.
    const last = await t.finishedSession(workout.id, [
        [bench, { weight: 80, reps: 5, rir: 3 }],
        [bench, { weight: 80, reps: 5 }]
    ]);

    await t.startWorkout();
    await t.settle();
    const rows = ".exercise-card.active .set-input-row";
    const view = () => page.evaluate(s => ({
        heads: [...document.querySelectorAll(".exercise-card.active .set-header-row .set-header-cell")].map(h => h.textContent.trim()),
        hints: [...document.querySelectorAll(s)].map(r => r.querySelector(".rir-input")?.placeholder ?? null),
        values: [...document.querySelectorAll(s)].map(r => r.querySelector(".rir-input")?.value ?? null)
    }), rows);
    let v = await view();
    check("a RIR heading after Kg and Reps", JSON.stringify(v.heads) === JSON.stringify(["Kg", "Reps", "RIR"]), JSON.stringify(v.heads));
    check("hints: last time's RIR, or – without one", JSON.stringify(v.hints) === JSON.stringify(["3", "–"]), JSON.stringify(v.hints));

    // It fits a phone: three boxes, the RIR one narrower, nothing off screen.
    const fit = await page.$eval(rows, r => {
        const w = sel => Math.round(r.querySelector(sel).getBoundingClientRect().width);
        return { kg: w(".weight-input"), reps: w(".reps-input"), rir: w(".rir-input"),
            right: Math.round(r.getBoundingClientRect().right), width: window.innerWidth,
            // Its number centred; the same height and line as the others.
            centred: getComputedStyle(r.querySelector(".rir-input")).textAlign === "center",
            boxes: [".weight-input", ".reps-input", ".rir-input"].map(sel => {
                const b = r.querySelector(sel).getBoundingClientRect(); return { top: b.top, bottom: b.bottom };
            }) };
    });
    check("fits: RIR narrower than Kg and Reps, the row on screen",
        fit.rir >= 36 && fit.rir < fit.reps && fit.right <= fit.width, JSON.stringify(fit));
    const [kgBox, repsBox, rirBox] = fit.boxes;
    check("RIR: number centred, the box level with Kg and Reps, top and bottom",
        fit.centred && rirBox.top === kgBox.top && rirBox.top === repsBox.top
            && rirBox.bottom === kgBox.bottom && rirBox.bottom === repsBox.bottom, JSON.stringify(fit));
    await t.shot("rir-row");

    // Set 1: 85 × 5, RIR typed as 12 stops at 1 (10 at most), then 2
    const [row1, row2] = await page.$$(rows);
    await (await row1.$(".weight-input")).type("85");
    await (await row1.$(".reps-input")).type("5");
    await (await row1.$(".rir-input")).type("12");
    const capped = await row1.evaluate(r => ({ value: r.querySelector(".rir-input").value, error: r.querySelector(".set-input-error").textContent }));
    check("RIR can't go over 10: 12 stops at 1, and the row says why",
        capped.value === "1" && /at most 10/.test(capped.error), JSON.stringify(capped));
    await row1.$eval(".rir-input", i => { i.value = ""; });
    await (await row1.$(".rir-input")).type("2");
    let posted = page.waitForResponse(r => r.request().method() === "POST" && /\/sets\?exerciseId=/.test(r.url()));
    await page.evaluate(() => document.activeElement.blur());
    let body = await (await posted).json();
    check("logged with RIR 2", body.rir === 2, JSON.stringify(body));
    await t.settle();
    const rirDelta = await row1.$eval(".set-input-cell[data-col=rir] .set-input-delta", d => ({
        text: d.textContent, classes: d.className
    }));
    check("RIR against last time's 3: red -1, like the other boxes",
        rirDelta.text === "-1" && /\bneg\b/.test(rirDelta.classes), JSON.stringify(rirDelta));
    await t.shot("rir-delta");

    // Set 2 without RIR: saved as none, the box shows –
    await (await row2.$(".weight-input")).type("85");
    await (await row2.$(".reps-input")).type("4");
    posted = page.waitForResponse(r => r.request().method() === "POST" && /\/sets\?exerciseId=/.test(r.url()));
    await page.evaluate(() => document.activeElement.blur());
    body = await (await posted).json();
    check("RIR left blank: logged without one", body.rir == null, JSON.stringify(body));
    await t.settle();
    v = await view();
    check("a logged set without RIR shows –", v.hints[1] === "–" && v.values[1] === "", JSON.stringify(v));

    // Changing set 1's RIR saves it
    await row1.$eval(".rir-input", i => { i.value = ""; });
    const put = page.waitForResponse(r => r.request().method() === "PUT" && /\/sets\/\d+$/.test(r.url()));
    await (await row1.$(".rir-input")).type("4");
    await page.evaluate(() => document.activeElement.blur());
    body = await (await put).json();
    check("changing it saves it: RIR 4", body.rir === 4, JSON.stringify(body));
    await t.settle();

    // The review before Finish: the best set with its RIR
    await page.click("#exercise-nav-next");
    await page.waitForSelector("#summary-finish-btn");
    await t.settle();
    const best = await page.$eval(".finish-row-sub", e => e.textContent.trim());
    check("review: Best 85 kg × 5 · RIR 4", best === "Best 85 kg × 5 · RIR 4", best);

    // The summary: a RIR column, – for none
    await page.click("#summary-finish-btn");
    await page.waitForFunction(() => /#\/workouts\/\d+\/sessions\/\d+\?date=/.test(location.hash) && !document.querySelector("#summary-finish-btn"));
    await page.waitForSelector(".summary-exercise-card .summary-set-row");
    await t.settle();
    const table = await page.$eval(".summary-exercise-card", c => ({
        head: [...c.querySelectorAll(".summary-set-header > *")].map(h => h.textContent.trim()),
        rir: [...c.querySelectorAll(".summary-set-row")].map(r => r.querySelectorAll(".summary-set-cell")[2]?.textContent.trim())
    }));
    check("summary: a RIR column, 4 and –", table.head.some(h => h === "RIR") && JSON.stringify(table.rir) === JSON.stringify(["4", "–"]),
        JSON.stringify(table));
    await t.shot("rir-summary");

    // The exercise's history
    await t.reloadAt(`#/exercises/${bench.id}/history`);
    await page.waitForSelector(".exh-session .exh-set");
    await t.settle();
    const sets = await page.$$eval(".exh-session:first-of-type .exh-set", els => els.map(e => e.textContent.replace("★", "").replace(/\s+/g, " ").trim()));
    check("history: 85 kg × 5 · RIR 4, then 85 kg × 4", sets[0] === "85 kg × 5 · RIR 4" && sets[1] === "85 kg × 4", JSON.stringify(sets));
});
