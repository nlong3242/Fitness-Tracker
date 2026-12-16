/* One workout in progress per account (the server answers 409). A workout
   opened on another device, after this page loaded, shows up when Start
   makes the session here (views/activeWorkout.js, session.js askAboutOther):
   go to it, discard it and start here, or cancel (nothing opens). The same
   workout in progress elsewhere is just resumed here, with no question.
   And a workout whose session went (discarded elsewhere) while another one
   was started there asks at its next set instead: discard it and log here. */
const { run } = require("./harness.cjs");

run({ prefix: "twodev", workoutName: "Here Day", exercises: 1 }, "#/home", async t => {
    const { page, check, workout } = t;
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const other = await t.api("POST", "/workouts", { name: "Phone Day" });
    await t.api("POST", `/workouts/${other.id}/exercises/${bench.id}/link`);
    await t.openHome();   // this page now knows both workouts, and nothing in progress

    // "The other device" opens a workout (Phone Day unless said) and logs a set
    async function openElsewhere(workoutId = other.id) {
        const s = await t.api("POST", `/workouts/${workoutId}/sessions`, {});
        await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${bench.id}`, { weight: 40, reps: 10 });
        return s;
    }
    // Here: tap Start on Here Day's card; returns the question asked
    async function startHere() {
        await page.click('#bottom-nav [data-tab="workouts"]');
        const start = `[aria-label="Start ${workout.name}"]`;
        await page.waitForSelector(start);
        await t.settle();
        await page.click(start);
        await page.waitForSelector(".modal-overlay .modal-message", { timeout: 15000 });
        await t.settle();
        return page.evaluate(() => ({
            message: document.querySelector(".modal-message").textContent,
            choices: [...document.querySelectorAll(".modal-overlay button")].map(b => b.textContent.trim())
        }));
    }
    const pick = label => page.evaluate(l => [...document.querySelectorAll(".modal-overlay button")]
        .find(b => b.textContent.trim() === l).click(), label);
    const unfinished = () => t.api("GET", "/sessions/unfinished");
    const titleIs = name => page.waitForFunction(n => {
        const h = document.querySelector(".workout-title-row h2");
        return h && h.textContent === n;
    }, { timeout: 15000 }, name);
    // Home loaded afresh, before the other device does anything: this page
    // then only hears of it from Start's 409.
    async function freshHome() {
        await t.reloadAt("#/home");
        await t.settle();
    }

    // 1. Cancel: nothing opens, nothing changes
    const first = await openElsewhere();
    let q = await startHere();
    check("Start: the question names the other workout", q.message === '"Phone Day" is in progress on another device.', q.message);
    check("…go to it, discard it and start here, or cancel", q.choices.join("|") === "Go to Phone Day|Discard it & start here|Cancel", q.choices.join("|"));
    await t.shot("two-devices-question");
    await pick("Cancel");
    await t.settle();
    check("Cancel: no workout opens", (await page.$(".exercise-card")) === null);
    check("…and the other workout is untouched", (await unfinished()).id === first.id);

    // 2. Go to it: that workout opens here, with its set
    q = await startHere();
    await pick("Go to Phone Day");
    await titleIs("Phone Day");
    const opened = await t.waitFor(() => document.querySelectorAll(".exercise-card.active .set-input-row.saved").length === 1);
    check("Go to: Phone Day opens here with its logged set", opened,
        `${await page.$$eval(".exercise-card.active .set-input-row.saved", rs => rs.length)} saved rows`);
    check("…still the same workout in progress", (await unfinished()).id === first.id);

    // 3. Discard it & start here: the other goes, Here Day starts
    await t.api("DELETE", `/sessions/${first.id}`);
    await freshHome();
    await openElsewhere();
    await startHere();
    await pick("Discard it & start here");
    await titleIs(workout.name);
    const now = await unfinished();
    check("Discard: Here Day is now the workout in progress, from Start", now && now.workoutId === workout.id, JSON.stringify(now));
    const otherSessions = await t.api("GET", `/workouts/${other.id}/sessions`);
    check("…Phone Day's open workout is gone", otherSessions.content.every(s => s.finished), JSON.stringify(otherSessions.content));

    // 4. The same workout in progress elsewhere: resumed, no question
    await t.api("DELETE", `/sessions/${now.id}`);
    await freshHome();
    const same = await openElsewhere(workout.id);
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(`[aria-label="Start ${workout.name}"]`);
    await t.settle();
    await page.click(`[aria-label="Start ${workout.name}"]`);
    await titleIs(workout.name);
    const resumed = await t.waitFor(() => document.querySelectorAll(".exercise-card.active .set-input-row.saved").length === 1);
    check("same workout: opens with the other device's set", resumed);
    check("…without asking", (await page.$(".modal-overlay")) === null);
    check("…in the same session", (await unfinished()).id === same.id);

    // 5. This workout's session goes elsewhere and Phone Day starts there:
    //    the next set here asks, discard it & log here
    await t.api("DELETE", `/sessions/${same.id}`);
    const phone = await openElsewhere();
    await page.click(".exercise-card.active .add-set-btn");
    const row = (await page.$$(".exercise-card.active .set-input-row")).pop();
    await (await row.$(".weight-input")).type("60");
    await (await row.$(".reps-input")).type("5");
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForSelector(".modal-overlay .modal-message", { timeout: 15000 });
    await t.settle();
    const choices = await page.$$eval(".modal-overlay button", bs => bs.map(b => b.textContent.trim()));
    check("a set after this one went: asked, discard it & log here", choices.join("|") === "Go to Phone Day|Discard it & log here|Cancel", choices.join("|"));
    await pick("Discard it & log here");
    await t.waitFor(() => document.querySelectorAll(".exercise-card.active .set-input-row.saved").length >= 1);
    await t.settle();
    const last = await unfinished();
    check("…Here Day is in progress again, with the set", last && last.workoutId === workout.id && last.id !== same.id
        && (await t.api("GET", `/sessions/${last.id}/sets`)).length === 1, JSON.stringify(last));
    check("…Phone Day's is gone", !(await t.api("GET", `/workouts/${other.id}/sessions`)).content.some(s => s.id === phone.id && !s.finished));
});
