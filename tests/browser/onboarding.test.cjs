/* Welcome, intro slides and Log in (views/login.js). A phone never logged
   in here opens on Welcome: Get started → 4 slides (Next, ‹ Back, Skip,
   the last one's "Let's set you up") → Create account; "Log in" ↔ the Log
   in page both ways. Every page fits a 390 × 844 screen. Log in checks
   what's missing, then logs in; Log out, and a login the server turned
   down, open straight on Log in, whose Back still reaches Welcome. */
const { run } = require("./harness.cjs");

run({ prefix: "onboard", workoutName: "Onboard Day" }, "#/home", async t => {
    const { page, check } = t;
    const { email } = await t.api("GET", "/auth/me");

    const pageIs = name => t.waitFor(p => {
        const s = document.getElementById("auth-screen");
        return !!s && s.dataset.page === p;
    }, name);
    // Nothing scrolls, nothing sticks out sideways, the main button is on screen.
    const fits = () => page.evaluate(() => {
        const s = document.getElementById("auth-screen");
        const main = s.querySelector(".onb-main, .onb-submit");
        const r = main && main.getBoundingClientRect();
        return s.scrollHeight <= s.clientHeight && s.scrollWidth <= s.clientWidth
            && (!r || (r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth));
    });
    const text = sel => page.$eval(sel, el => el.textContent.replace(/\s+/g, " ").trim()).catch(() => null);
    const open = async () => {
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForSelector("#auth-screen");
        await page.evaluate(() => document.fonts.ready);
    };

    // 1. First open on this phone: Welcome
    await page.evaluate(() => localStorage.clear());
    await open();
    check("never logged in here: Welcome", await pageIs("welcome"));
    check("Welcome: title, tagline, Get started, Log in link",
        await text(".onb-title") === "Tsu2Track" && await text(".onb-tagline") === "Log every set. Beat last time."
        && await text("#onb-start") === "Get started" && await text(".onb-switch") === "Already have an account? Log in");
    check("Welcome: the app icon shows", await page.$eval(".onb-icon img", i => i.complete && i.naturalWidth > 0));
    check("Welcome fits the screen", await fits());
    check("no tab bar or app page behind", await page.$eval("#app-content", el => el.children.length === 0));
    await t.shot("onboarding-01-welcome");

    // 2. The slides
    const titles = ["Plan your week", "Log every set", "Rest, then go again", "See yourself improve"];
    await page.click("#onb-start");
    for (let i = 0; i < 4; i++) {
        await page.waitForSelector(`.onb-slide[data-slide="${i}"]`);
        await page.waitForFunction(() => { const i = document.querySelector(".onb-phone img"); return i.complete && i.naturalWidth > 0; }, { timeout: 5000 }).catch(() => {});
        const s = await page.evaluate(() => ({
            title: document.querySelector(".onb-slide-title").textContent,
            on: [...document.querySelectorAll(".onb-dot")].map(d => d.classList.contains("on")),
            next: document.getElementById("onb-next").textContent,
            image: (i => i.complete && i.naturalWidth === 390)(document.querySelector(".onb-phone img"))
        }));
        check(`slide ${i + 1}: "${titles[i]}", dot ${i + 1} of 4 lit, its screen shows`,
            s.title === titles[i] && s.on.length === 4 && s.on.every((on, k) => on === (k === i)) && s.image, JSON.stringify(s));
        check(`slide ${i + 1}: button says ${i === 3 ? "Let's set you up" : "Next"}`, s.next === (i === 3 ? "Let's set you up" : "Next"), s.next);
        check(`slide ${i + 1} fits the screen`, await fits());
        await t.shot(`onboarding-0${i + 2}-slide-${i + 1}`);
        if (i < 3) await page.click("#onb-next");
    }
    await page.click("#onb-back");
    check("Back: the slide before", !!(await page.waitForSelector('.onb-slide[data-slide="2"]', { timeout: 3000 }).catch(() => null)));
    await page.click("#onb-next");
    await page.waitForSelector('.onb-slide[data-slide="3"]');
    await page.click("#onb-next");
    check("Let's set you up: Create account", await pageIs("signup"));
    await page.click("#onb-back");
    check("its Back: the last slide", !!(await page.waitForSelector('.onb-slide[data-slide="3"]', { timeout: 3000 }).catch(() => null)));
    for (let i = 0; i < 3; i++) await page.click("#onb-back");
    await page.waitForSelector('.onb-slide[data-slide="0"]');
    await page.click("#onb-skip");
    check("Skip: Create account", await pageIs("signup"));
    check("Create account fits the screen", await fits());
    check("Create account asks a new password", await page.$eval("#auth-password", i => i.autocomplete === "new-password"));
    await page.click("#onb-back");
    await page.waitForSelector('.onb-slide[data-slide="0"]');
    await page.click("#onb-back");
    check("Back from slide 1: Welcome", await pageIs("welcome"));

    // 3. Log in, both ways
    await page.click("#onb-to-login");
    check("Log in link: the Log in page", await pageIs("login"));
    const login = await page.evaluate(() => ({
        tabs: document.querySelectorAll(".auth-tab").length,
        placeholders: [...document.querySelectorAll("#auth-screen input")].filter(i => i.placeholder).length,
        title: document.querySelector(".onb-card-title").textContent,
        password: document.getElementById("auth-password").autocomplete,
        focused: document.activeElement && document.activeElement.tagName === "INPUT"
    }));
    check("Log in: Welcome back, no tabs, no placeholders, no field focused",
        login.title === "Welcome back" && login.tabs === 0 && login.placeholders === 0 && !login.focused, JSON.stringify(login));
    check("Log in: the saved password can fill in", login.password === "current-password");
    check("Log in fits the screen", await fits());
    await t.shot("onboarding-06-login");
    await page.click("#onb-to-signup");
    check("Create an account: Create account", await pageIs("signup"));
    await page.click("#onb-back");
    check("its Back: Log in", await pageIs("login"));
    await page.click("#onb-back");
    check("Log in's Back: Welcome", await pageIs("welcome"));

    // 4. Logging in
    await page.click("#onb-to-login");
    await pageIs("login");
    await page.click("#auth-submit");
    check("empty: Email is required.", await text("#auth-error") === "Email is required.");
    await page.type("#auth-email", email);
    await page.type("#auth-password", "wrong-password");
    await page.click("#auth-show");
    check("Show: the password as text, Hide", await page.$eval("#auth-password", i => i.type) === "text" && await text("#auth-show") === "Hide");
    await page.click("#auth-submit");
    check("wrong password: the server's message", await t.waitFor(() => {
        const e = document.getElementById("auth-error");
        return !e.hidden && e.textContent.length > 0 && !/required/.test(e.textContent);
    }), await text("#auth-error"));
    check("…and back to dots", await page.$eval("#auth-password", i => i.type) === "password");
    await page.evaluate(() => { const i = document.getElementById("auth-password"); i.focus(); i.value = ""; });
    await page.type("#auth-password", "password123");
    await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded" }), page.click("#auth-submit")]);
    await t.appStarted();
    check("logged in: the app, no login layer", !!(await page.waitForSelector("#home-greeting", { timeout: 15000 }).catch(() => null))
        && !(await page.$("#auth-screen")));

    // 5. Log out: straight to Log in
    await page.goto(page.url().split("#")[0] + "#/settings", { waitUntil: "domcontentloaded" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.tap("#settings-logout-btn");
    await t.tap(".modal-confirm");
    await page.waitForNavigation({ waitUntil: "domcontentloaded" }).catch(() => {});
    await page.waitForSelector("#auth-screen");
    check("after Log out: Log in, not Welcome", await pageIs("login"));
    await page.click("#onb-back");
    check("…whose Back reaches Welcome", await pageIs("welcome"));

    // 6. A small phone (iPhone SE, 375 × 667): Welcome and the slides still fit
    await page.setViewport({ width: 375, height: 667, deviceScaleFactor: 1 });
    check("small phone: Welcome fits", await fits());
    await page.click("#onb-start");
    for (let i = 0; i < 4; i++) {
        await page.waitForSelector(`.onb-slide[data-slide="${i}"]`);
        check(`small phone: slide ${i + 1} fits`, await fits());
        if (i === 3) await t.shot("onboarding-07-small-phone");
        else await page.click("#onb-next");
    }
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });

    // 7. A login the server turned down: Log in too
    await page.evaluate(() => localStorage.setItem("fitness.authToken", "not-a-real-token"));
    await open();
    check("expired login: Log in", await pageIs("login"));
    check("…and the bad token is gone", await page.evaluate(() => localStorage.getItem("fitness.authToken")) === null);
});
