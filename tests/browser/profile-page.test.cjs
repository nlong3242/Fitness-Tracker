/* Profile in the Settings style (views/profile.js): You (Name, Date of Birth with
   the age, Height) and Goal (workouts a week, − n +) cards, then Save; the
   first-time set-up is the same form under "Welcome!" with Let's go. */
const { run } = require("./harness.cjs");

run({ prefix: "profile", workoutName: "Prof Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    // Born 12 Mar 1998: the age it is today
    const now = new Date();
    const age = now.getFullYear() - 1998 - ((now.getMonth() < 2 || (now.getMonth() === 2 && now.getDate() < 12)) ? 1 : 0);
    await t.api("PUT", "/profile?weekStart=" + new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7).toLocaleDateString("en-CA"),
        { name: "Tester", birthDate: "1998-03-12", heightCm: 178, weeklyGoal: 3 });

    await page.evaluate(() => { location.hash = "#/settings/profile"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForFunction(() => document.getElementById("profile-name")?.value === "Tester");
    await t.settle();
    const v = await page.evaluate(() => ({
        back: document.getElementById("profile-back-btn").textContent.trim(),
        sections: [...document.querySelectorAll("#profile-form .section-label")].map(l => l.textContent.trim()),
        labels: [...document.querySelectorAll(".profile-row .profile-label")].map(l => l.firstChild.textContent.trim()),
        born: document.getElementById("profile-birth-text").textContent,
        height: document.getElementById("profile-height").value,
        goal: document.getElementById("profile-goal").value,
        save: document.getElementById("profile-submit").textContent.trim(),
        // A tap on Born lands on the date picker
        bornTap: (() => {
            const r = document.getElementById("profile-birth-text").getBoundingClientRect();
            return document.elementFromPoint(r.x + 10, r.y + r.height / 2).id;
        })(),
        fits: document.documentElement.scrollWidth <= 390
    }));
    check("Back says Settings", v.back === "Settings", v.back);
    check("You and Goal cards", v.sections.join() === "You,Goal", v.sections.join());
    check("rows: Name, Date of Birth, Height, Workouts a week", v.labels.join() === "Name,Date of Birth,Height,Workouts a week", v.labels.join());
    check("Born shows the date and age", v.born === `12 Mar 1998 · ${age}`, v.born);
    check("a tap on Born opens the date picker", v.bornTap === "profile-birth", v.bornTap);
    check("height 178, goal 3, Save", v.height === "178" && v.goal === "3" && v.save === "Save", JSON.stringify(v));
    check("fits at 390px", v.fits);
    await t.shot("profile-page");

    // Change them: a new date, the goal up one; saved, back to Settings.
    await page.evaluate(() => {
        const b = document.getElementById("profile-birth");
        b.value = "2000-01-05";
        b.dispatchEvent(new Event("change"));
    });
    check("Born follows a new date", (await page.$eval("#profile-birth-text", e => e.textContent)).startsWith("5 Jan 2000 · "));
    await page.click("#profile-goal-plus");
    check("+ steps the goal", await page.$eval("#profile-goal", g => g.value) === "4");
    const saved = page.waitForResponse(r => r.request().method() === "PUT" && /\/profile\?/.test(r.url()));
    await page.click("#profile-submit");
    await saved;
    await page.waitForSelector("#settings-profile-btn");
    const server = await t.api("GET", "/profile");
    check("saved", server.birthDate === "2000-01-05" && server.weeklyGoal === 4 && server.heightCm === 178, JSON.stringify(server));

    // The first-time set-up: the same form under Welcome!
    await page.evaluate(() => import(new URL("src/views/profile.js", location.href).href).then(m => m.showProfileSetup()));
    await page.waitForSelector("#profile-setup #profile-form");
    await t.settle();
    const s = await page.evaluate(() => ({
        title: document.querySelector("#profile-setup .page-title").textContent,
        name: document.getElementById("profile-name").value,
        born: document.getElementById("profile-birth-text").textContent,
        save: document.getElementById("profile-submit").textContent.trim()
    }));
    check("set-up: Welcome!, empty, Let's go", s.title === "Welcome!" && s.name === "" && s.born === "Pick a date" && s.save === "Let's go", JSON.stringify(s));
    await page.click("#profile-submit");
    check("set-up: the name is needed", await page.$eval("#profile-error", e => !e.hidden && e.textContent === "Name is required."));
    await t.shot("profile-setup");
});
