/* Sign-up steps 3–5 and Done (views/setup.js), for an account with no
   profile yet. Step 3 Name (needed, no Back: the account is made), 4 the
   weekly goal (− 3 +, 1 to 14), 5 Date of Birth + Height (optional;
   Finish or Skip for now), which saves it all; closing part-way starts
   again at step 3. Done: "look around first" → Home with the name and
   goal; "Make my first workout" → Create Workout. */
const { run, API } = require("./harness.cjs");

run({ prefix: "onbsetup", workoutName: "Setup Day" }, "#/home", async t => {
    const { page, check } = t;

    // A brand-new account (no profile), logged in on this page.
    const newAccount = async () => {
        const res = await fetch(API + "/auth/signup", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: `onbnew${Date.now()}${Math.floor(Math.random() * 1000)}@test.dev`, password: "password123", inviteCode: "test" })
        });
        const { token } = await res.json();
        await page.evaluate(tk => { localStorage.clear(); localStorage.setItem("fitness.authToken", tk); }, token);
        await page.goto(page.url().split("#")[0] + "#/home", { waitUntil: "domcontentloaded" });
        await page.reload({ waitUntil: "domcontentloaded" });
        await page.waitForSelector("#setup-screen");
        await page.evaluate(() => document.fonts.ready);
        return token;
    };
    const profileOf = async token => {
        const res = await fetch(API + "/profile", { headers: { Authorization: `Bearer ${token}` } });
        return res.status === 204 ? null : res.json();
    };
    const pageIs = name => t.waitFor(p => { const s = document.getElementById("setup-screen"); return !!s && s.dataset.page === p; }, name);
    const fits = () => page.evaluate(() => {
        const s = document.getElementById("setup-screen");
        const r = s.querySelector(".onb-main").getBoundingClientRect();
        return s.scrollHeight <= s.clientHeight && s.scrollWidth <= s.clientWidth && r.bottom <= innerHeight;
    });
    const text = sel => page.$eval(sel, el => el.textContent.replace(/\s+/g, " ").trim()).catch(() => null);
    const error = () => page.$eval("#setup-screen #auth-error", e => (e.hidden ? "" : e.textContent));
    const fill = async (sel, value) => {
        await page.evaluate(s => { const i = document.querySelector(s); i.focus(); i.value = ""; }, sel);
        if (value) await page.type(sel, value);
    };
    const goal = () => page.evaluate(() => ({
        n: document.getElementById("setup-goal").textContent,
        minus: document.getElementById("setup-goal-minus").disabled,
        plus: document.getElementById("setup-goal-plus").disabled
    }));

    // 1. Step 3: the name
    const first = await newAccount();
    check("no profile: the steps open on step 3", await pageIs("name"));
    check("Step 3 of 5, What should we call you?", await text("#setup-screen .onb-step-count") === "Step 3 of 5"
        && await text("#setup-screen .onb-step-title") === "What should we call you?");
    check("no Back: the account is made", await page.$eval("#onb-back", b => getComputedStyle(b).visibility === "hidden"));
    check("step 3 fits the screen", await fits());
    await t.shot("onboarding-10-step-3");
    await page.click("#auth-submit");
    check("empty: Name is required.", await error() === "Name is required.");
    await fill("#setup-name", "Alex");
    await page.click("#auth-submit");

    // 2. Step 4: the weekly goal
    check("Continue: step 4", await pageIs("goal"));
    let g = await goal();
    check("starts at 3", g.n === "3" && !g.minus && !g.plus, JSON.stringify(g));
    check("step 4 fits the screen", await fits());
    await t.shot("onboarding-11-step-4");
    for (let i = 0; i < 3; i++) await page.click("#setup-goal-minus");
    g = await goal();
    check("− stops at 1", g.n === "1" && g.minus, JSON.stringify(g));
    for (let i = 0; i < 15; i++) if (!(await goal()).plus) await page.click("#setup-goal-plus");
    g = await goal();
    check("+ stops at 14", g.n === "14" && g.plus, JSON.stringify(g));
    for (let i = 0; i < 10; i++) await page.click("#setup-goal-minus");
    await page.click("#onb-back");
    check("Back: step 3, the name kept", await pageIs("name") && await page.$eval("#setup-name", i => i.value) === "Alex");
    await page.click("#auth-submit");
    await pageIs("goal");
    check("…and the goal kept", (await goal()).n === "4");
    await page.click("#auth-submit");

    // 3. Step 5: about you
    check("Continue: step 5", await pageIs("about"));
    check("Finish and Skip for now", await text("#auth-submit") === "Finish" && await text("#setup-skip") === "Skip for now");
    check("step 5 fits the screen", await fits());
    await t.shot("onboarding-12-step-5");
    await fill("#setup-height", "90");
    await page.click("#auth-submit");
    check("height 90: between 100 and 250", await error() === "Height must be between 100 and 250 cm.");
    await page.click("#onb-back");
    await pageIs("goal");
    await page.click("#auth-submit");
    await pageIs("about");
    check("Back and on: the height kept", await page.$eval("#setup-height", i => i.value) === "90");

    // 4. Closed part-way: nothing saved, starts again at step 3
    await page.reload({ waitUntil: "domcontentloaded" });
    check("reopened: step 3 again", await pageIs("name"));
    check("…nothing saved yet", await profileOf(first) === null);

    // 5. All the way, with the optional bits
    await fill("#setup-name", "Alex");
    await page.click("#auth-submit");
    await pageIs("goal");
    await page.click("#setup-goal-plus");
    await page.click("#auth-submit");
    await pageIs("about");
    // Under 16: the picker stops at 16 years ago, and a later date is refused.
    check("the picker stops at 16 years ago", await page.$eval("#setup-birth", b => b.max) === await page.evaluate(() => new Date(new Date().getFullYear() - 16, new Date().getMonth(), new Date().getDate()).toLocaleDateString("en-CA")));
    await page.evaluate(() => {
        const b = document.getElementById("setup-birth");
        b.value = new Date(new Date().getFullYear() - 12, 0, 5).toLocaleDateString("en-CA");
        b.dispatchEvent(new Event("change"));
    });
    await page.click("#auth-submit");
    check("under 16 refused", await t.waitFor(() => document.getElementById("auth-error").textContent === "You must be 16 or older to use Tsu2Track.")
        && await pageIs("about"), await text("#auth-error"));
    await page.evaluate(() => {
        const b = document.getElementById("setup-birth");
        b.value = "2000-01-05";
        b.dispatchEvent(new Event("change"));
    });
    check("Date of Birth shows the date and the age", /^5 Jan 2000 · \d+$/.test(await text("#setup-birth-text")), await text("#setup-birth-text"));
    await fill("#setup-height", "178");
    await page.click("#auth-submit");
    check("Finish: Done", await pageIs("done"));
    check("You're all set, Alex", await text("#setup-screen h1") === "You're all set, Alex");
    check("Done fits the screen", await fits());
    await t.shot("onboarding-13-done");
    const saved = await profileOf(first);
    check("saved: name, goal 4, date of birth, height",
        saved && saved.name === "Alex" && saved.weeklyGoal === 4 && saved.birthDate === "2000-01-05" && saved.heightCm === 178, JSON.stringify(saved));
    await page.click("#setup-look-around");
    check("look around first: Home, no layer", !(await page.$("#setup-screen"))
        && await t.waitFor(() => /Alex/.test((document.getElementById("home-greeting") || {}).textContent || "")));
    check("…with the goal of 4", await t.waitFor(() => /\/ 4 /.test((document.getElementById("home-week-foot") || {}).textContent || "")),
        await text("#home-week-foot"));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#home-greeting");
    await t.settle();
    check("reopened: no steps any more", !(await page.$("#setup-screen")));

    // 6. Skip for now, then Make my first workout
    const second = await newAccount();
    await fill("#setup-name", "Sam");
    await page.click("#auth-submit");
    await pageIs("goal");
    await page.click("#auth-submit");
    await pageIs("about");
    await fill("#setup-height", "90"); // skipped, so never checked or saved
    await page.click("#setup-skip");
    check("Skip for now: Done", await pageIs("done"));
    const skipped = await profileOf(second);
    check("saved: name and goal 3 only", skipped && skipped.name === "Sam" && skipped.weeklyGoal === 3
        && skipped.birthDate == null && skipped.heightCm == null, JSON.stringify(skipped));
    await page.click("#setup-first-workout");
    check("Make my first workout: Create Workout", !(await page.$("#setup-screen"))
        && await t.waitFor(() => (document.querySelector("#app-content .page-title") || {}).textContent === "Create Workout"));
    await t.tap("#back-btn");
    check("its Back: the Workouts list", await t.waitFor(() => document.querySelector('#bottom-nav [data-tab="workouts"].active')
        && !document.getElementById("new-workout-name")));
});
