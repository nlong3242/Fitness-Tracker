/* An exercise page's Overview (components/exerciseOverview.js) on the
   page itself, no card: three tiles about you (Best set, Last time, Done
   n times, from History's records and the count of sessions), How to do
   it (numbered steps), Muscles worked and Details in boxes, Also called ·
   Built-in under them. History keeps its card. The page's ⋮ has no box. */
const { run } = require("./harness.cjs");

run({ prefix: "exoverview", workoutName: "Overview Day", exercises: 1 }, "#/home", async t => {
    const { page, check, workout } = t;
    const [ex] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const base = page.url().split("#")[0];

    const open = async () => {
        await page.goto(base + `#/exercises/${ex.id}`, { waitUntil: "domcontentloaded" });
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await page.waitForFunction(() => document.querySelector('.exo-stat[data-stat="done"] .exo-stat-value')?.textContent !== "…");
        await t.settle();
    };
    const tiles = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll(".exo-stat")].map(s => [s.dataset.stat, {
        label: s.querySelector(".exo-stat-label").textContent,
        value: s.querySelector(".exo-stat-value").textContent.replace(/\s+/g, " ").trim(),
        sub: s.querySelector(".exo-stat-sub").textContent
    }])));

    // Never done.
    await open();
    let tl = await tiles();
    check("never done: Best set –, No sets yet; Last time Never; Done 0 times",
        tl.best.label === "Best set" && tl.best.value === "–" && tl.best.sub === "No sets yet"
        && tl.last.value === "Never" && tl.done.value === "0" && tl.done.sub === "times", JSON.stringify(tl));

    const layout = await page.evaluate(() => {
        const body = getComputedStyle(document.getElementById("exp-body"));
        const more = document.querySelector(".page-top .more-btn .more-box");
        return {
            border: body.borderTopWidth, bg: body.backgroundColor,
            headings: [...document.querySelectorAll(".exo-sec")].map(h => h.textContent),
            steps: document.querySelectorAll(".exo-steps li").length,
            boxes: [...document.querySelectorAll(".exo-box-label")].map(l => l.textContent),
            moreBorder: getComputedStyle(more).borderTopWidth, moreBg: getComputedStyle(more).backgroundColor
        };
    });
    check("on the page, not in a card", layout.border === "0px" && layout.bg === "rgba(0, 0, 0, 0)", JSON.stringify(layout));
    check("You, How to do it, Muscles worked, Details", layout.headings.join("|") === "You|How to do it|Muscles worked|Details", layout.headings.join("|"));
    check("the cues as numbered steps", layout.steps === (ex.cues ? ex.cues.split("\n").filter(Boolean).length : layout.steps) && layout.steps > 0, String(layout.steps));
    check("muscles and details in boxes",
        ["Primary muscle groups", "Secondary muscle groups", "Category", "Equipment", "Logged as", "Unilateral"].every(l => layout.boxes.includes(l)),
        layout.boxes.join("|"));
    check("no tab bar on the page", await page.$eval("#bottom-nav", n => getComputedStyle(n).display === "none"));
    check("the ⋮ has no box", layout.moreBorder === "0px" && layout.moreBg === "rgba(0, 0, 0, 0)", JSON.stringify(layout));
    await page.click(".page-top .more-btn");
    await page.waitForSelector(".action-menu-item");
    check("and still opens its menu", (await page.$$eval(".action-menu-item", is => is.map(i => i.textContent))).includes("Edit exercise"));
    await page.keyboard.press("Escape");
    await page.evaluate(() => document.querySelector(".action-menu-backdrop, .action-menu-overlay")?.click());
    await t.settle();

    // Two finished workouts: 80 × 5 (≈ 93.3) and 85 × 3 (≈ 93.5, the best).
    for (const [weight, reps] of [[80, 5], [85, 3]]) {
        const s = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
        await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex.id}`, { weight, reps });
        await t.api("POST", `/sessions/${s.id}/finish`, {});
    }
    await open();
    tl = await tiles();
    const today = await page.evaluate(() => new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" }));
    check("Best set: the best by estimated max, with its date", tl.best.value === "85 kg × 3" && tl.best.sub === today, JSON.stringify(tl.best));
    check("Last time: Today, with the date", tl.last.value === "Today" && tl.last.sub === today, JSON.stringify(tl.last));
    check("Done: 2 times", tl.done.value === "2" && tl.done.sub === "times", JSON.stringify(tl.done));
    await t.shot("exercise-overview-1");
    await page.evaluate(() => document.getElementById("app-scroll").scrollTo(0, 5000));
    await t.settle();
    await t.shot("exercise-overview-2");

    // History keeps its card; back on Overview, no card again.
    await page.evaluate(() => document.querySelector('.exp-tabs [data-tab="history"]').click());
    await page.waitForSelector(".exh-session");
    check("History keeps its card", await page.$eval("#exp-body", b => getComputedStyle(b).borderTopWidth) !== "0px");
    await page.evaluate(() => document.querySelector('.exp-tabs [data-tab="overview"]').click());
    await page.waitForSelector(".exo-stats");
    check("Overview again: no card", await page.$eval("#exp-body", b => getComputedStyle(b).borderTopWidth) === "0px");
});
