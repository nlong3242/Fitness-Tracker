/* The workout overview's ‹ goes back where it was opened from
   (views/workoutDetail.js origin, ?back= in the route): ‹ Home from Home's
   day card, ‹ Calendar from the calendar's month or day page, ‹ Workouts
   from the Workouts list. That tab stays lit, a reload keeps it, and the
   overview's own pages (an exercise) come back to it without losing it. */
const { run } = require("./harness.cjs");

run({ prefix: "ovback", workoutName: "Back Day", exercises: 1 }, "#/home", async t => {
    const { page, check, workout } = t;
    const today = new Date().toLocaleDateString("en-CA");
    await t.api("POST", "/scheduled-workouts", { date: today, workoutId: workout.id });
    const base = page.url().split("#")[0];

    const overview = async () => {
        await page.waitForSelector("#workout-back-btn");
        await t.settle();
        return page.evaluate(() => ({
            back: document.getElementById("workout-back-btn").textContent.trim(),
            hash: location.hash,
            lit: document.querySelector("#bottom-nav .active")?.dataset.tab
        }));
    };
    const hash = () => page.evaluate(() => location.hash);
    const reloadOn = async h => {
        await page.goto(base + h, { waitUntil: "domcontentloaded" });
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await t.settle();
    };

    // 1. From Home's day card: ‹ Home
    await t.openHome();
    await t.tap("#home-day-card .home-card-name");
    let o = await overview();
    check("from Home: ‹ Home, Home lit, ?back=home",
        o.back === "Home" && o.hash === `#/workouts/${workout.id}?back=home` && o.lit === "home", JSON.stringify(o));
    await t.shot("overview-back-home");

    // An exercise from it, then back: still ‹ Home
    await page.click("#exercise-list li");
    await page.waitForSelector(".back-link");
    await t.settle();
    await page.click(".back-link");
    o = await overview();
    check("an exercise and back: still ‹ Home", o.back === "Home" && o.hash.endsWith("?back=home"), JSON.stringify(o));

    // A reload keeps it
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    o = await overview();
    check("after a reload: still ‹ Home", o.back === "Home" && o.lit === "home", JSON.stringify(o));

    await page.click("#workout-back-btn");
    check("‹ Home goes to Home", await t.waitFor(() => location.hash === "#/home" && !!document.getElementById("home-day-card")));
    await t.settle();

    // 2. From the calendar's month: ‹ Calendar, back to the month
    await page.click('#bottom-nav [data-tab="calendar"]');
    await page.waitForSelector("#cal-agenda .schedule-row.status-planned");
    await t.settle();
    const month = await hash();
    await t.tap("#cal-agenda .schedule-row.status-planned .schedule-row-name");
    o = await overview();
    check("from the month: ‹ Calendar, Calendar lit",
        o.back === "Calendar" && o.hash === `#/workouts/${workout.id}?back=calendar/${today.slice(0, 7)}` && o.lit === "calendar", JSON.stringify(o));
    await page.click("#workout-back-btn");
    check("‹ Calendar goes back to the month", await t.waitFor(m => location.hash === m && !!document.querySelector("#cal-agenda"), month));
    await t.settle();
    check("…with today still picked", await page.$eval(`.calendar-cell[data-date="${today}"]`, c => c.classList.contains("selected")));

    // 3. From a day page: back to that day
    await reloadOn(`#/calendar/${today}`);
    await page.waitForSelector(".schedule-row.status-planned");
    await t.settle();
    await t.tap(".schedule-row.status-planned .schedule-row-name");
    o = await overview();
    check("from a day page: ‹ Calendar", o.back === "Calendar" && o.hash.endsWith(`?back=calendar/${today}`), JSON.stringify(o));
    await page.click("#workout-back-btn");
    check("‹ Calendar goes back to the day", await t.waitFor(d => location.hash === `#/calendar/${d}`, today));
    await t.settle();

    // 4. From the Workouts list: ‹ Workouts, as always
    await reloadOn("#/workouts");
    await page.waitForSelector(".workout-row-text");
    await t.settle();
    await t.tap(".workout-row-text");
    o = await overview();
    check("from the list: ‹ Workouts, no ?back", o.back === "Workouts" && o.hash === `#/workouts/${workout.id}` && o.lit === "workouts",
        JSON.stringify(o));
    await page.click("#workout-back-btn");
    check("‹ Workouts goes to the list", await t.waitFor(() => location.hash === "#/workouts" && !!document.querySelector(".workout-card")));
});
