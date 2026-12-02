/* Going back into the workout in progress (components/resumeWorkout.js)
   lands on the exercise whose set was logged last, not wherever the page
   was left: Resume on Home, the Workouts tab, the overview and the
   calendar, and the rest-over pop-up tapped on another page. Nothing
   logged yet: the first. A reload still reopens the page that was
   showing. */
const { run } = require("./harness.cjs");

run({ prefix: "resumelast", workoutName: "Last Day", exercises: 3 }, "#/home", async t => {
    const { page, check, workout } = t;
    const [first, second, third] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const today = new Date().toLocaleDateString("en-CA");
    await t.api("POST", "/scheduled-workouts", { date: today, workoutId: workout.id });
    const base = page.url().split("#")[0];

    // The exercise showing in the live workout, by its tab's name.
    const showing = async () => {
        await page.waitForSelector(".exercise-pill.active");
        await t.settle();
        return page.$eval(".exercise-pill.active", p => p.getAttribute("aria-label"));
    };
    const goHome = async () => {
        await page.click("#workout-home-btn");
        await page.waitForSelector("#home-greeting");
        await t.settle();
    };
    const reloadOn = async hash => {
        await page.goto(base + hash, { waitUntil: "domcontentloaded" });
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await t.settle();
    };

    // Nothing logged: Start, Home, Resume → the first
    await t.startWorkout();
    await page.click(".exercise-pill:nth-child(3)");
    await goHome();
    await page.click('.home-card-btn[data-action="resume"]');
    check("nothing logged: Resume opens the first exercise", (await showing()) === first.name, await showing());
    await goHome();

    // Sets on the first, the third, then the second (logged last)
    const s = await t.api("POST", `/workouts/${workout.id}/sessions`, { startedAt: new Date().toISOString() });
    for (const ex of [first, third, second]) {
        await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex.id}`, { weight: 50, reps: 5 });
    }

    // Left on the third (not where the last set was)
    await reloadOn(`#/live?exercise=${third.id}`);
    check("a reload reopens the page that was showing", (await showing()) === third.name, await showing());
    await goHome();

    await page.click('.home-card-btn[data-action="resume"]');
    check("Home's Resume: the exercise logged last", (await showing()) === second.name, await showing());

    await page.click(".exercise-pill:nth-child(1)");
    await goHome();
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(`[aria-label="Resume ${workout.name}"]`);
    await t.settle();
    await page.click(`[aria-label="Resume ${workout.name}"]`);
    check("the Workouts tab's Resume: the same", (await showing()) === second.name, await showing());

    await page.click(".exercise-pill:nth-child(3)");
    await goHome();
    await reloadOn(`#/workouts/${workout.id}`);
    await page.waitForSelector("#workout-start-btn.live");
    await page.click("#workout-start-btn");
    check("the overview's Resume: the same", (await showing()) === second.name, await showing());

    await page.click(".exercise-pill:nth-child(1)");
    await goHome();
    await reloadOn(`#/calendar/${today}`);
    await page.waitForSelector(".schedule-start.live");
    await page.click(".schedule-start.live");
    check("the calendar's Resume: the same", (await showing()) === second.name, await showing());

    // A newer set elsewhere moves it
    await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${first.id}`, { weight: 55, reps: 5 });
    await goHome();
    await reloadOn("#/home");
    await page.click('.home-card-btn[data-action="resume"]');
    check("after a newer set on the first: the first", (await showing()) === first.name, await showing());

    // The "Rest's over" pop-up, tapped on Home: the same rule
    await goHome();
    await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${third.id}`, { weight: 50, reps: 6 });
    await page.evaluate(() => localStorage.setItem("restTimerEndsAt", String(Date.now() - 2000)));
    await reloadOn("#/home");
    await page.waitForSelector("#rest-timer-popup");
    await page.click("#rest-timer-popup");
    check("the rest-over pop-up on Home: the exercise logged last", (await showing()) === third.name, await showing());
});
