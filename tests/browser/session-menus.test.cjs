/* A finished session's two ⋮ menus, each with what the other has:
   - the summary's Add exercise: picked, then the editing page opens on it;
     Back returns to the summary, which lists it once it has sets
   - the editing page's Delete session: asks first; Cancel keeps it,
     Delete removes the session and goes to Past sessions. */
const { run } = require("./harness.cjs");

run({ prefix: "sesmenu", workoutName: "Menu Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const base = page.url().split("#")[0];
    const s = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
    await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${bench.id}`, { weight: 80, reps: 5 });
    await t.api("POST", `/sessions/${s.id}/finish`, {});
    const extra = (await t.api("GET", "/exercises")).find(e => e.name === "Dumbbell Curl");
    const sessionGone = async () => (await t.api("GET", `/workouts/${workout.id}/sessions?page=0`)
        .then(p => (p.content || p).every(x => x.id !== s.id)));
    const labels = () => page.$$eval(".action-menu-item", b => b.map(x => x.textContent));
    const choose = async label => {
        await page.$$eval(".action-menu-item", (b, l) => b.find(x => x.textContent === l).click(), label);
    };

    await page.goto(base + `#/workouts/${workout.id}/sessions/${s.id}?date=${s.date}`, { waitUntil: "domcontentloaded" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector(".summary-exercise-card");
    await t.settle();

    // 1. Summary ⋮ → Add exercise → the picker, then its editing page
    await page.click("#summary-more-btn");
    await page.waitForSelector(".action-menu-item");
    check("summary ⋮: Add exercise, Delete session", (await labels()).join() === "Add exercise,Delete session", (await labels()).join());
    await choose("Add exercise");
    await page.waitForSelector("#picker-list .picker-checkbox");
    await t.settle();
    const listed = await page.$$eval("#picker-list .picker-select-row", rs => rs.map(r => Number(r.dataset.id)));
    check("the picker leaves out what's in it", listed.length > 0 && !listed.includes(bench.id));
    await page.type("#picker-search", extra.name);
    await page.waitForFunction(n => {
        const rows = document.querySelectorAll("#picker-list .picker-select-row");
        return rows.length > 0 && rows[0].textContent.includes(n);
    }, {}, extra.name);
    await page.click("#picker-list .picker-select-row");
    await page.waitForSelector("#picker-add-btn:not([disabled])");
    await page.waitForFunction(() => {
        const b = document.getElementById("picker-add-btn").getBoundingClientRect();
        return document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest("#picker-add-btn");
    });
    await page.click("#picker-add-btn");
    await page.waitForFunction(n => document.querySelector(".exercise-card.active .exercise-card-name")
        ?.textContent.includes(n), { timeout: 15000 }, extra.name);
    await t.settle();
    check("the editing page opens on it", /\/edit\?/.test(await page.evaluate(() => location.hash)));
    const snapshot = await t.api("GET", `/sessions/${s.id}/exercises`);
    check("added to the session", snapshot.some(x => x.exerciseId === extra.id), JSON.stringify(snapshot.map(x => x.exerciseId)));

    // Log a set so it stays, then Back: the summary lists it
    await page.click(".exercise-card.active .add-set-btn");
    const row = (await page.$$(".exercise-card.active .set-input-row")).pop();
    const posted = t.response("POST", /\/sets\?exerciseId=/);
    await (await row.$(".weight-input")).type("12");
    await (await row.$(".reps-input")).type("10");
    await page.evaluate(() => document.activeElement.blur());
    await posted;
    await t.settle();
    await page.click("#edit-session-back-btn");
    await page.waitForSelector("#summary-more-btn");
    await page.waitForFunction(() => document.querySelectorAll(".summary-exercise-card").length === 2, { timeout: 15000 });
    check("Back: the summary lists it", true);

    // 2. Editing page ⋮ → Delete session
    await page.click(".summary-exercise-card");
    await page.waitForSelector(".workout-title-row .more-btn");
    await t.settle();
    await page.click(".workout-title-row .more-btn");
    await page.waitForSelector(".action-menu-item");
    check("editing ⋮: Add exercise, Delete session", (await labels()).join() === "Add exercise,Delete session", (await labels()).join());
    await t.shot("session-menus-edit");
    await choose("Delete session");
    await page.waitForSelector(".modal-confirm");
    await t.settle();
    check("asks first", (await page.$eval(".modal-message", e => e.textContent)).startsWith("Delete the session from "));
    await page.click(".modal-cancel");
    await t.settle();
    check("Cancel keeps it", !(await sessionGone()) && !!(await page.$(".exercise-card.active")));

    await page.click(".workout-title-row .more-btn");
    await page.waitForSelector(".action-menu-item");
    await choose("Delete session");
    await page.waitForSelector(".modal-confirm");
    await t.settle();
    await page.click(".modal-confirm");
    await page.waitForFunction(() => !document.getElementById("edit-session-back-btn"), { timeout: 15000 });
    await t.settle();
    check("Delete removes it", await sessionGone());
    check("and goes to Past sessions", /#\/workouts\/\d+\/sessions$/.test(await page.evaluate(() => location.hash)),
        await page.evaluate(() => location.hash));
    check("the tab bar is back", !(await page.evaluate(() => document.body.classList.contains("nav-hidden"))));
});
