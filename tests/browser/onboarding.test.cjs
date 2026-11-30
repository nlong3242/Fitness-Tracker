/* Welcome, intro slides and Log in (views/login.js). A phone never logged
   in here opens on Welcome: Get started → 5 slides (Next, ‹ Back, Skip,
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
    const titles = ["Plan your week", "Train without distraction", "Log every set", "Rest, then go again", "See yourself improve"];
    await page.click("#onb-start");
    for (let i = 0; i < titles.length; i++) {
        await page.waitForSelector(`.onb-slide[data-slide="${i}"]`);
        await page.waitForFunction(() => { const i = document.querySelector(".onb-phone img"); return i.complete && i.naturalWidth > 0; }, { timeout: 5000 }).catch(() => {});
        const s = await page.evaluate(() => ({
            title: document.querySelector(".onb-slide-title").textContent,
            on: [...document.querySelectorAll(".onb-dot")].map(d => d.classList.contains("on")),
            next: document.getElementById("onb-next").textContent,
            image: (i => i.complete && i.naturalWidth === 390)(document.querySelector(".onb-phone img"))
        }));
        check(`slide ${i + 1}: "${titles[i]}", dot ${i + 1} of ${titles.length} lit, its screen shows`,
            s.title === titles[i] && s.on.length === titles.length && s.on.every((on, k) => on === (k === i)) && s.image, JSON.stringify(s));
        check(`slide ${i + 1}: button says ${i === titles.length - 1 ? "Let's set you up" : "Next"}`, s.next === (i === titles.length - 1 ? "Let's set you up" : "Next"), s.next);
        check(`slide ${i + 1} fits the screen`, await fits());
        await t.shot(`onboarding-0${i + 2}-slide-${i + 1}`);
        if (i < titles.length - 1) await page.click("#onb-next");
    }
    await page.click("#onb-back");
    check("Back: the slide before", !!(await page.waitForSelector(`.onb-slide[data-slide="${titles.length - 2}"]`, { timeout: 3000 }).catch(() => null)));
    await page.click("#onb-next");
    await page.waitForSelector(`.onb-slide[data-slide="${titles.length - 1}"]`);
    await page.click("#onb-next");
    check("Let's set you up: the privacy page", await pageIs("privacy"));
    const privacyPage = () => page.evaluate(() => ({
        ticked: document.getElementById("onb-agree").checked,
        off: document.getElementById("auth-submit").disabled,
        title: document.querySelector(".onb-privacy h1").textContent,
        points: document.querySelectorAll(".onb-privacy-points li").length,
        label: document.querySelector(".onb-agree").textContent.replace(/\s+/g, " ").trim()
    }));
    let pp = await privacyPage();
    check("privacy: We care about your privacy, three points, an unticked box, Continue off",
        pp.title === "We care about your privacy" && pp.points === 3 && !pp.ticked && pp.off
        && pp.label === "I'm 16 or older and agree to the Privacy Policy", JSON.stringify(pp));
    check("privacy page fits the screen", await fits());
    await t.shot("onboarding-08a-privacy");
    await page.click("#auth-submit");
    check("…Continue does nothing until ticked", await page.$eval("#auth-screen", sc => sc.dataset.page) === "privacy");
    // The full policy opens here, and its Back keeps the page as it was.
    await page.click("#onb-read-policy");
    check("Privacy Policy (in the tick's sentence): the policy, in the app, not a tick", await pageIs("policy")
        && await t.waitFor(() => document.querySelectorAll("#onb-policy section").length > 5));
    const policy = await page.evaluate(() => ({
        title: document.querySelector("#onb-policy h1").textContent,
        backLinks: document.querySelectorAll("#onb-policy .back-top, #onb-policy .back").length,
        health: [...document.querySelectorAll("#onb-policy h2")].some(h => h.textContent === "Apple Health")
    }));
    check("…all of it, without its links out of the app", policy.title === "Tsu2Track privacy policy" && policy.backLinks === 0 && policy.health,
        JSON.stringify(policy));
    await t.shot("onboarding-08b-policy");
    await page.click("#onb-back");
    check("…its Back: the privacy page, still unticked", await pageIs("privacy") && !(await privacyPage()).ticked);
    await page.click(".onb-agree-box");
    pp = await privacyPage();
    check("ticked: Continue on", pp.ticked && !pp.off, JSON.stringify(pp));
    await page.click(".onb-agree-box");
    check("unticked: off again", (await privacyPage()).off);
    await page.click(".onb-agree-box");
    await page.click("#auth-submit");
    check("ticked, Continue: step 1", await pageIs("step1"));
    await page.click("#onb-back");
    check("step 1's Back: the privacy page, still ticked", await pageIs("privacy") && (await privacyPage()).ticked);
    await page.click("#onb-back");
    check("its Back: the last slide", !!(await page.waitForSelector(`.onb-slide[data-slide="${titles.length - 1}"]`, { timeout: 3000 }).catch(() => null)));
    for (let i = 0; i < titles.length - 1; i++) await page.click("#onb-back");
    await page.waitForSelector('.onb-slide[data-slide="0"]');
    await page.click("#onb-skip");
    check("Skip: the privacy page, the tick kept", await pageIs("privacy") && (await privacyPage()).ticked);
    await page.click("#auth-submit");
    await pageIs("step1");

    // 2b. Sign-up steps 1–2 (a real sign-up is at the end)
    const step = () => page.evaluate(() => ({
        count: document.querySelector(".onb-step-count").textContent,
        bar: Math.round(document.querySelector(".onb-progress span").getBoundingClientRect().width
            / document.querySelector(".onb-progress").clientWidth * 100),
        title: document.querySelector(".onb-step-title").textContent,
        button: document.getElementById("auth-submit").textContent
    }));
    const error = () => page.$eval("#auth-error", e => (e.hidden ? "" : e.textContent));
    const fill = async (sel, value) => {
        await page.evaluate(s => { const i = document.querySelector(s); i.focus(); i.value = ""; }, sel);
        if (value) await page.type(sel, value);
    };
    const submitSays = async message => {
        await page.click("#auth-submit");
        return t.waitFor(m => { const e = document.getElementById("auth-error"); return !e.hidden && e.textContent === m; }, message);
    };
    let st = await step();
    check("step 1: Step 1 of 5, a fifth of the bar, Got an invite code?, Continue",
        st.count === "Step 1 of 5" && st.bar >= 18 && st.bar <= 22 && st.title === "Got an invite code?" && st.button === "Continue", JSON.stringify(st));
    check("step 1 fits the screen", await fits());
    await t.shot("onboarding-08-step-1");
    check("step 1, empty: Invite code is required.", await submitSays("Invite code is required."));
    await fill("#auth-invite", "wrong-code");
    await page.click("#auth-submit");
    check("Continue: step 2", await pageIs("step2"));
    st = await step();
    check("step 2: Step 2 of 5, two fifths, Make your account, Create account",
        st.count === "Step 2 of 5" && st.bar >= 38 && st.bar <= 42 && st.title === "Make your account" && st.button === "Create account", JSON.stringify(st));
    check("step 2: iOS can suggest a new password",
        await page.evaluate(() => document.getElementById("auth-email").autocomplete === "username"
            && document.getElementById("auth-password").autocomplete === "new-password"
            && document.getElementById("auth-confirm").autocomplete === "new-password"));
    check("step 2: At least 8 characters. under Password", await text(".onb-step .auth-hint") === "At least 8 characters.");
    check("step 2 fits the screen", await fits());
    check("step 2: a Privacy policy link", await text("#onb-privacy-link") === "Privacy policy");
    await t.shot("onboarding-09-step-2");
    // Errors in the order they'd be fixed.
    check("empty: Email is required.", await submitSays("Email is required."));
    await fill("#auth-email", "someone@gmail");
    check("Invalid email format.", await submitSays("Invalid email format."));
    await fill("#auth-email", "newcomer@test.dev");
    check("Password is required.", await submitSays("Password is required."));
    await fill("#auth-password", "short");
    check("Password must be at least 8 characters.", await submitSays("Password must be at least 8 characters."));
    await fill("#auth-password", "password123");
    check("Password confirmation is required.", await submitSays("Password confirmation is required."));
    await fill("#auth-confirm", "password124");
    check("Passwords do not match.", await submitSays("Passwords do not match."));
    await page.click("#auth-show");
    check("one Show for both passwords", await page.evaluate(() =>
        document.getElementById("auth-password").type === "text" && document.getElementById("auth-confirm").type === "text"));
    await fill("#auth-confirm", "password123");
    await page.click("#auth-submit");
    check("wrong invite code: back to step 1 with the server's message", await pageIs("step1")
        && await t.waitFor(() => document.getElementById("auth-error").textContent === "Invalid invite code."), await error());
    check("…the code still there to fix", await page.$eval("#auth-invite", i => i.value) === "wrong-code");
    check("no account made, not logged in", await page.evaluate(() => !localStorage.getItem("fitness.authToken")));
    await page.click("#auth-submit");
    await pageIs("step2");
    check("step 2 keeps what was typed", await page.evaluate(() =>
        document.getElementById("auth-email").value === "newcomer@test.dev" && document.getElementById("auth-confirm").value === "password123"));
    check("…its error gone, passwords hidden again", await error() === ""
        && await page.$eval("#auth-password", i => i.type) === "password");
    await page.click("#onb-back");
    check("step 2's Back: step 1", await pageIs("step1"));
    await page.click("#onb-back");
    await pageIs("privacy");
    await page.click("#onb-back");
    await page.waitForSelector('.onb-slide[data-slide="0"]');
    check("step 1's Back: the slide Skip was on", true);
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
    check("Create an account: the privacy page", await pageIs("privacy"));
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
    for (let i = 0; i < titles.length; i++) {
        await page.waitForSelector(`.onb-slide[data-slide="${i}"]`);
        check(`small phone: slide ${i + 1} fits`, await fits());
        if (i === titles.length - 1) await t.shot("onboarding-07-small-phone");
        else await page.click("#onb-next");
    }
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });

    // 7. A login the server turned down: Log in too
    await page.evaluate(() => localStorage.setItem("fitness.authToken", "not-a-real-token"));
    await open();
    check("expired login: Log in", await pageIs("login"));
    check("…and the bad token is gone", await page.evaluate(() => localStorage.getItem("fitness.authToken")) === null);

    // 8. Signing up for real
    await page.click("#onb-to-signup");
    await pageIs("privacy");
    await page.click(".onb-agree-box");
    await page.click("#auth-submit");
    await pageIs("step1");
    await fill("#auth-invite", "test");
    await page.click("#auth-submit");
    await pageIs("step2");
    await fill("#auth-email", email);   // already has an account
    await fill("#auth-password", "password123");
    await fill("#auth-confirm", "password123");
    await page.click("#auth-submit");
    check("email taken: stays on step 2 with the server's message", await t.waitFor(() => {
        const e = document.getElementById("auth-error");
        return !e.hidden && e.textContent.length > 0;
    }) && await page.$eval("#auth-screen", s => s.dataset.page) === "step2", await error());
    const fresh = `newcomer${Date.now()}@test.dev`;
    await fill("#auth-email", fresh);
    await Promise.all([page.waitForNavigation({ waitUntil: "domcontentloaded" }), page.click("#auth-submit")]);
    check("Create account: logged in as the new account", await t.waitFor(() => !!localStorage.getItem("fitness.authToken"))
        && !(await page.$("#auth-screen")));
    check("…and on to step 3", !!(await page.waitForSelector("#setup-screen[data-page=name]", { timeout: 15000 }).catch(() => null)));
});
