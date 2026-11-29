/* Home's Bodyweight and Steps tiles (views/home.js, pages/home.css): side
   by side, 168px tall in every Bodyweight state (no log, typing, today,
   days ago, an old weigh-in's note, a week's change), titles in full.
   Inline logging still works: + Log today, type, Return saves; empty cancels;
   the rest of the tile opens the history page. The Steps tile (with the
   Health stub): tapping it opens the Steps page (Back comes Home), the
   current streak sits under the meter (the flame and the number; its label "3-day streak, today to go" while a run
   to yesterday waits on today, "No streak yet" with none), the badge
   says Done at the goal, Connect Health asks without leaving Home, and it
   stays 168px in each. */
const { run } = require("./harness.cjs");
const { installHealthStub, setStubSteps, lastDays } = require("./healthStub.cjs");

function addDays(iso, n) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d + n).toLocaleDateString("en-CA");
}

run({ prefix: "hometiles", workoutName: "Tile Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const today = new Date().toLocaleDateString("en-CA");

    const openHome = () => t.openHome();
    const tiles = () => page.evaluate(() => {
        const box = el => { const r = el.getBoundingClientRect(); return { h: Math.round(r.height), w: Math.round(r.width), top: Math.round(r.top) }; };
        const shown = id => { const el = document.getElementById(id); return !!el && !el.hidden; };
        const [weight, steps] = document.querySelectorAll(".home-tile");
        const titleFits = [...document.querySelectorAll(".home-tile-title")].every(tl => tl.scrollWidth <= tl.clientWidth);
        return {
            weight: box(weight), steps: box(steps), titleFits,
            value: document.getElementById("home-weight-value").textContent,
            badge: shown("home-weight-badge") ? document.getElementById("home-weight-badge").textContent : null,
            note: shown("home-weight-note") ? document.getElementById("home-weight-note").textContent : null,
            trend: shown("home-weight-trend") ? document.getElementById("home-weight-trend").textContent : null,
            badgeFont: getComputedStyle(document.querySelector(".home-tile-badge")).fontSize,
            valueFont: getComputedStyle(document.querySelector(".home-tile-value")).fontSize,
            // nothing in a tile's number row spills past the tile
            fits: [...document.querySelectorAll(".home-tile-body")].every(b => b.scrollWidth <= b.clientWidth),
            stepsText: document.querySelectorAll(".home-tile-value")[1].textContent.replace(/\s+/g, " ").trim()
        };
    });
    const heights = [];

    // 1. No weigh-in yet
    await openHome();
    let s = await tiles();
    heights.push(s.weight.h, s.steps.h);
    check("side by side, same size", s.weight.top === s.steps.top && s.weight.h === s.steps.h && s.weight.w === s.steps.w, JSON.stringify(s));
    check("168px tall", s.weight.h === 168, s.weight.h);
    check("titles in full", s.titleFits);
    check("no weigh-in: – and No log", s.value === "–" && s.badge === "No log", JSON.stringify(s));
    check("big numbers", parseFloat(s.valueFont) >= 28, s.valueFont);
    check("small badges", parseFloat(s.badgeFont) < 12.5, s.badgeFont);
    // In a browser there's no Apple Health: no count, a note instead (health-steps covers the app).
    check("steps in a browser: – over the goal, and where they come from", s.stepsText === "– / 10k"
        && await page.$eval("#home-steps-note", n => !n.hidden && n.textContent === "From Apple Health, in the iPhone app"), s.stepsText);
    check("the numbers fit inside their tiles", s.fits);
    await t.shot("home-tiles-01-no-log");

    // 2. Typing a weight: same height; empty cancels
    // Home ignores a tap within 400 ms of editing ending; on the test's
    // clock that's a tick rather than a real wait.
    await t.clock.install();
    const typing = () => t.waitFor(() => {
        const i = document.getElementById("home-weight-input");
        return !i.hidden && document.activeElement === i;
    });
    await t.tap("#home-log-weight-btn");
    check("typing: the input replaces the number", await typing());
    s = await tiles();
    heights.push(s.weight.h);
    await t.shot("home-tiles-02-typing");
    check("typing: kg stays inside the tile", await page.evaluate(() => {
        const unit = document.querySelector("#home-weight-tile .home-tile-unit").getBoundingClientRect();
        const body = document.querySelector("#home-weight-tile .home-tile-body").getBoundingClientRect();
        return unit.right <= body.right + 0.5;
    }));
    check("typing: the button says Save", (await page.$eval("#home-log-weight-btn", b => b.textContent)) === "✓ Save");
    await page.keyboard.press("Enter");
    check("empty Return cancels", await t.waitFor(() =>
        document.getElementById("home-weight-input").hidden && document.getElementById("home-weight-value").textContent === "–"));
    await t.clock.tick(500);

    // 3. Log 72.5: Today
    await t.tap("#home-log-weight-btn");
    await typing();
    await page.keyboard.type("72.5");
    const saved = page.waitForResponse(r => r.url().includes(`/bodyweight/${today}`) && r.request().method() === "PUT");
    await page.keyboard.press("Enter");
    await saved;
    await page.waitForFunction(() => document.getElementById("home-weight-badge").textContent === "Today");
    s = await tiles();
    heights.push(s.weight.h);
    check("logged: 72.5, Today", s.value === "72.5" && s.badge === "Today", JSON.stringify(s));

    // 4. A week's change: the trend line fits too
    await t.api("PUT", `/bodyweight/${addDays(today, -7)}`, { weightKg: 73.1 });
    await openHome();
    s = await tiles();
    heights.push(s.weight.h);
    check("a week's change shows", /0\.6 kg this week/.test(s.trend || ""), s.trend);
    check("a logged weight fits its tile too", s.fits);
    await t.shot("home-tiles-03-today-trend");

    // 5. Only older weigh-ins: "2d ago", then the note
    await t.api("DELETE", `/bodyweight/${today}`);
    await t.api("PUT", `/bodyweight/${addDays(today, -2)}`, { weightKg: 72.9 });
    await openHome();
    s = await tiles();
    heights.push(s.weight.h);
    check("two days old: 2d ago", s.badge === "2d ago" && s.value === "72.9", JSON.stringify(s));
    check("…with the title still in full", s.titleFits);
    await t.api("DELETE", `/bodyweight/${addDays(today, -2)}`);
    await openHome();
    s = await tiles();
    heights.push(s.weight.h);
    check("a week old: Last logged note, no badge", s.badge === null && /^Last logged /.test(s.note || ""), JSON.stringify(s));
    await t.shot("home-tiles-04-old");

    check("168px in every state", heights.every(h => h === 168), heights.join(","));

    // 6. The rest of the tile opens the history page
    await t.tap("#home-weight-tile .home-tile-title");
    check("tapping the tile opens Bodyweight", await t.waitFor(() => location.hash.startsWith("#/bodyweight")), page.url());

    // 7. Steps: the tile opens the Steps page; Back comes Home
    await openHome();
    await t.tap("#home-steps-tile .home-tile-title");
    check("tapping the Steps tile opens the Steps page", await t.waitFor(() => location.hash.startsWith("#/steps")
        && !!document.getElementById("steps-back-btn")), page.url());
    check("…Back says Home", await page.$eval("#steps-back-btn", b => b.textContent.trim()) === "Home");
    await t.tap("#steps-back-btn");
    check("…and Back goes Home", await t.waitFor(() => location.hash === "#/home" && !!document.getElementById("home-steps-tile")), page.url());

    const stepsTile = () => page.evaluate(() => {
        const badge = document.getElementById("home-steps-badge");
        return {
            h: Math.round(document.getElementById("home-steps-tile").getBoundingClientRect().height),
            value: document.getElementById("home-steps-value").textContent,
            goal: document.getElementById("home-steps-goal").textContent.trim(),
            badge: badge.hidden ? null : badge.textContent.trim(),
            badgeClass: badge.className,
            streak: document.getElementById("home-steps-streak").hidden ? null
                : document.getElementById("home-steps-streak").getAttribute("aria-label") + " " + document.getElementById("home-steps-streak-num").textContent,
            streakNone: document.getElementById("home-steps-streak").classList.contains("none"),
            flame: !!document.querySelector("#home-steps-streak svg.home-steps-streak-flame"),
            connect: !document.getElementById("home-steps-connect").hidden,
            titleFits: [...document.querySelectorAll(".home-tile-title")].every(tl => tl.scrollWidth <= tl.clientWidth)
        };
    });
    const stepHeights = [];

    // 8. A streak to yesterday, today still to go: 3, labelled "today to go"
    await installHealthStub(page, { steps: lastDays([2000, 11000, 12500, 10000, 4200]), asked: true });
    await openHome();
    check("streak: the counts are in", await t.waitFor(() => document.getElementById("home-steps-value").textContent === "4,200"));
    let st = await stepsTile();
    stepHeights.push(st.h);
    check("streak: 3, today to go, with the flame, over / 10k", st.streak === "3-day streak, today to go 3" && st.flame && !st.streakNone
        && st.goal === "/ 10k", JSON.stringify(st));
    check("…no badge before the goal", st.badge === null, JSON.stringify(st));
    check("…the titles still in full", st.titleFits);
    await t.shot("home-tiles-05-steps-streak");

    // 9. Today at the goal: Done
    await setStubSteps(page, lastDays([2000, 11000, 12500, 10000, 10400]));
    await openHome();
    check("at the goal: the counts are in", await t.waitFor(() => document.getElementById("home-steps-value").textContent === "10,400"));
    st = await stepsTile();
    stepHeights.push(st.h);
    check("at the goal: Done", st.badge === "Done" && /logged/.test(st.badgeClass), JSON.stringify(st));
    check("…and the streak counts today: 4", st.streak === "4-day streak 4", JSON.stringify(st));
    await t.shot("home-tiles-06-steps-done");

    // 9b. A run longer than the 7 days read first: read further back for the streak
    await setStubSteps(page, lastDays([500, 10000, 10000, 10000, 10000, 10000, 10000, 10000, 10000, 10000, 10000, 2500]));
    await openHome();
    check("a 10-day run: 10", await t.waitFor(() => document.getElementById("home-steps-streak-num").textContent === "10"),
        await page.$eval("#home-steps-streak", b => b.getAttribute("aria-label")));
    st = await stepsTile();
    stepHeights.push(st.h);
    check("…still fits", st.titleFits, JSON.stringify(st));

    // 10. No streak, under the goal: no badge, 0 (sunk)
    await setStubSteps(page, lastDays([12000, 3000, 5000]));
    await openHome();
    check("no streak: the counts are in", await t.waitFor(() => document.getElementById("home-steps-value").textContent === "5,000"));
    st = await stepsTile();
    stepHeights.push(st.h);
    check("no streak, under the goal: no badge", st.badge === null, JSON.stringify(st));
    check("…0, No streak yet, sunk", st.streak === "No streak yet 0" && st.streakNone, JSON.stringify(st));
    await t.shot("home-tiles-08-steps-no-streak");

    // 11. Not asked yet: Connect Health asks, and stays on Home
    await installHealthStub(page, { steps: lastDays([12000, 3000, 5000]), asked: false });
    await openHome();
    st = await stepsTile();
    stepHeights.push(st.h);
    check("not asked: Connect Health", st.connect && st.value === "–", JSON.stringify(st));
    await t.shot("home-tiles-07-steps-connect");
    await t.tap("#home-steps-connect");
    check("Connect Health: the counts, still on Home", await t.waitFor(() =>
        document.getElementById("home-steps-value").textContent === "5,000" && location.hash === "#/home"), page.url());
    check("…asked Health once", await page.evaluate(() =>
        window.__healthCalls.filter(c => c.method === "requestAuthorization").length === 1));
    await t.settle();
    check("…and didn't open the Steps page", await page.evaluate(() => location.hash === "#/home" && !document.getElementById("steps-back-btn")));
    st = await stepsTile();
    stepHeights.push(st.h);
    check("Steps tile 168px in every state", stepHeights.every(h => h === 168), stepHeights.join(","));
});
