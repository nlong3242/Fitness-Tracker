/* Settings, Bodyweight and Timers in Home's style (views/settings.js,
   bodyweight.js): Settings is a card with who's logged in, then rows in
   You / Workouts / Account, each saying what's set; Bodyweight opens from
   there too, with the latest weight, the range's change, the chart and
   the weigh-ins by month, each with a ⋮. Steps (under Bodyweight) says
   the goal, and the streak with Apple Health (the stub), and opens the
   Steps page with Back to Settings. */
const { run } = require("./harness.cjs");
const { installHealthStub, lastDays } = require("./healthStub.cjs");

run({ prefix: "setpages", workoutName: "Set Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const day = n => new Date(Date.now() - n * 86400000).toLocaleDateString("en-CA");
    for (const [n, kg] of [[20, 74.0], [9, 73.4], [5, 73.1], [2, 72.6]]) {
        await t.api("PUT", `/bodyweight/${day(n)}`, { weightKg: kg });
    }

    await page.evaluate(() => { location.hash = "#/settings"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#settings-profile-btn");
    await page.waitForFunction(() => /kg/.test(document.getElementById("settings-bodyweight-btn-sub").textContent)
        && document.getElementById("settings-email").textContent !== "…");
    await t.settle();
    const s = await page.evaluate(() => ({
        back: document.getElementById("settings-back-btn").textContent.trim(),
        avatar: document.getElementById("settings-avatar").textContent,
        name: document.getElementById("settings-name").textContent,
        sections: [...document.querySelectorAll(".section-label")].map(l => l.textContent.trim()),
        rows: [...document.querySelectorAll(".settings-row")].map(r => r.querySelector(".settings-row-label").textContent),
        bw: document.getElementById("settings-bodyweight-btn-sub").textContent,
        steps: document.getElementById("settings-steps-btn-sub").textContent,
        timers: document.getElementById("settings-rest-btn-sub").textContent,
        danger: [...document.querySelectorAll(".settings-row.danger")].map(r => r.textContent.trim()),
        fits: document.documentElement.scrollWidth <= 390
    }));
    check("Back says Home", s.back === "Home", s.back);
    check("who's logged in: a letter and the name", s.avatar === "T" && s.name === "Tester", JSON.stringify(s));
    check("You, Workouts, Account", s.sections.join() === "You,Workouts,Account", s.sections.join());
    check("rows in order", s.rows.join() === "Profile,Bodyweight,Steps,Timers,Change password,Privacy policy,Log out,Log out everywhere,Delete account", s.rows.join());
    const privacy = await page.$eval("#settings-privacy-btn", a => {
        const r = a.getBoundingClientRect(), pw = document.getElementById("settings-password-btn").getBoundingClientRect();
        return { tag: a.tagName, sameSize: Math.abs(r.height - pw.height) < 1 && Math.abs(r.width - pw.width) < 1 };
    });
    check("Privacy policy: a row like the ones around it", privacy.tag === "BUTTON" && privacy.sameSize, JSON.stringify(privacy));
    check("Bodyweight says the latest", s.bw === "72.6 kg · 2 days ago", s.bw);
    check("Steps in a browser: just the goal", s.steps === "Goal 10,000", s.steps);
    check("Timers says what's set", /^Rest \d+:\d\d · one side \d+:\d\d · stopwatch (on|off)$/.test(s.timers), s.timers);
    check("Log out and Delete account rows in red", s.danger.join() === "Log out,Log out everywhere,Delete account");
    check("fits at 390px", s.fits);
    await t.shot("settings");

    // Log out asks first; Cancel stays logged in
    await t.tap("#settings-logout-btn");
    await page.waitForSelector(".modal-confirm");
    await t.settle();
    const ask = await page.evaluate(() => ({
        message: document.querySelector(".modal-message").textContent,
        confirm: document.querySelector(".modal-confirm").textContent
    }));
    check("Log out asks first", ask.message === "Log out on this device?" && ask.confirm === "Log out", JSON.stringify(ask));
    await t.shot("settings-logout-ask");
    await page.click(".modal-cancel");
    await page.waitForFunction(() => !document.querySelector(".modal-overlay"));
    check("Cancel stays logged in", await page.evaluate(() => location.hash === "#/settings"
        && !document.getElementById("settings-logout-btn").disabled));

    // Privacy policy: its own page inside the app (a new-window link does
    // nothing in the iPhone app), with the policy's text, and Back returns.
    await t.tap("#settings-privacy-btn");
    await page.waitForSelector("#settings-policy section");
    await t.settle();
    const policy = await page.evaluate(() => ({
        hash: location.hash, back: document.getElementById("privacy-back-btn").textContent.trim(),
        title: document.querySelector("#settings-policy h1")?.textContent.trim(),
        sections: document.querySelectorAll("#settings-policy section").length,
        nav: (() => { const n = document.getElementById("bottom-nav"); return !!n && n.getClientRects().length > 0
            && getComputedStyle(n).visibility !== "hidden" && getComputedStyle(n).opacity !== "0"; })()
    }));
    check("Privacy policy opens in the app with the policy in it",
        policy.hash === "#/settings/privacy" && policy.back === "Settings" && /privacy/i.test(policy.title || "") && policy.sections > 3, JSON.stringify(policy));
    check("…with no tab bar", !policy.nav, JSON.stringify(policy));
    await t.shot("settings-privacy");
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    check("…and comes back after a reload", await t.waitFor(() => !!document.querySelector("#settings-policy section")));
    await t.tap("#privacy-back-btn");
    await page.waitForSelector("#settings-bodyweight-btn");
    await t.settle();

    // Bodyweight from Settings
    await t.tap("#settings-bodyweight-btn");
    await page.waitForSelector(".bw-row");
    await t.settle();
    const bw = await page.evaluate(() => ({
        back: document.getElementById("bw-back-btn").textContent.trim(),
        latest: document.getElementById("bw-latest").textContent,
        changeLabel: document.getElementById("bw-change-label").textContent,
        change: document.getElementById("bw-change").textContent,
        down: document.getElementById("bw-change").classList.contains("down"),
        range: document.querySelector(".bw-range.selected").textContent,
        rows: [...document.querySelectorAll(".bw-row")].map(r => ({
            kg: r.querySelector(".bw-row-kg").textContent, change: r.querySelector(".bw-row-change").textContent,
            more: !!r.querySelector(".more-btn.plain")
        })),
        fits: document.documentElement.scrollWidth <= 390
    }));
    check("Back says Settings", bw.back === "Settings", bw.back);
    check("the latest, big", bw.latest === "72.6kg", bw.latest);
    check("1M: this month's change, green when down",
        bw.range === "1M" && bw.changeLabel === "This month" && bw.change === "−1.4 kg" && bw.down, JSON.stringify(bw));
    check("weigh-ins newest first with the change and a ⋮",
        bw.rows[0].kg === "72.6kg" && bw.rows[0].change === "−0.5" && bw.rows.every(r => r.more), JSON.stringify(bw.rows));
    check("fits at 390px", bw.fits);
    await t.shot("bodyweight");

    // ⋮ → Delete
    await page.click(".bw-row .more-btn");
    await page.waitForSelector(".action-menu-item");
    const items = await page.$$eval(".action-menu-item", b => b.map(x => x.textContent));
    check("⋮: Edit weigh-in, Delete", items.join() === "Edit weigh-in,Delete", items.join());
    await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent === "Delete").click());
    await page.waitForSelector(".modal-confirm");
    await t.settle();
    await page.click(".modal-confirm");
    await page.waitForFunction(() => document.getElementById("bw-latest")?.textContent === "73.1kg");
    check("deleted: the one before is the latest", (await t.api("GET", "/bodyweight")).length === 3);

    // Back to Settings, then Timers
    await t.tap("#bw-back-btn");
    await page.waitForSelector("#settings-rest-btn");
    check("Back goes to Settings", await page.evaluate(() => location.hash) === "#/settings");
    await t.tap("#settings-rest-btn");
    await page.waitForSelector("#rest-settings-value");
    await t.settle();
    const tm = await page.evaluate(() => ({
        back: document.getElementById("rest-back-btn").textContent.trim(),
        sections: [...document.querySelectorAll(".section-label")].map(l => l.textContent.trim()),
        fits: document.documentElement.scrollWidth <= 390
    }));
    check("Timers: Back says Settings, two sections",
        tm.back === "Settings" && tm.sections.join() === "During a workout,Between sets", JSON.stringify(tm));
    check("Timers: fits at 390px", tm.fits);
    await t.shot("timers");

    // Opened from Home's tile after Settings: Back goes Home, not Settings,
    // also after a reload on the page.
    await t.backToTabs();
    await page.click('#bottom-nav [data-tab="home"]');
    await page.waitForSelector("#home-weight-tile");
    await t.settle();
    await page.click("#home-weight-tile .home-tile-title, #home-weight-tile");
    await page.waitForSelector("#bw-back-btn");
    check("from Home: Back says Home", await page.$eval("#bw-back-btn", b => b.textContent.trim()) === "Home");
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#bw-back-btn");
    check("after a reload: still Home", await page.$eval("#bw-back-btn", b => b.textContent.trim()) === "Home");
    await t.tap("#bw-back-btn");
    await page.waitForSelector("#home-weight-tile");
    check("Back goes to Home", await page.evaluate(() => location.hash) === "#/home");

    // Steps from Settings: Back says Settings and goes there
    await page.click("#home-settings-btn");
    await t.tap("#settings-steps-btn");
    check("Steps opens the Steps page", await t.waitFor(() => location.hash.startsWith("#/steps") && !!document.getElementById("steps-back-btn")), page.url());
    check("…Back says Settings", await page.$eval("#steps-back-btn", b => b.textContent.trim()) === "Settings");
    await t.tap("#steps-back-btn");
    check("…and goes to Settings", await t.waitFor(() => location.hash === "#/settings" && !!document.getElementById("settings-steps-btn")), page.url());

    // With Apple Health: the streak too (3 days to yesterday, today to go)
    await installHealthStub(page, { steps: lastDays([1000, 10500, 12000, 10000, 3000]), asked: true });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#settings-steps-btn");
    check("Steps with Health: the goal and the streak", await t.waitFor(() =>
        document.getElementById("settings-steps-btn-sub").textContent === "Goal 10,000 · 3-day streak"),
        await page.$eval("#settings-steps-btn-sub", e => e.textContent));
    await t.settle();
    await t.shot("settings-steps-streak");
});
