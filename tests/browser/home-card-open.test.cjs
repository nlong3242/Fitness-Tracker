/* Home's day card opens its workout's overview (views/home.js renderDayCard
   c.opens, wireDayCard openWorkout) when tapped outside its buttons, while
   it has a workout to do: today's plan, a later day's plan, or a workout in
   progress. Its buttons keep their jobs. Done (View Summary), nothing
   planned and skipped cards open nothing. The overview's ‹ goes back to
   Home (overview-back.test.cjs); Home stays lit. */
const { run, addDays } = require("./harness.cjs");

run({ prefix: "homeopen", workoutName: "Open Day", exercises: 1 }, "#/home", async t => {
    const { page, check, workout } = t;
    const today = new Date().toLocaleDateString("en-CA");
    const tomorrow = addDays(today, 1);
    const other = await t.api("POST", "/workouts", { name: "Later One" });
    const plan = (date, workoutId) => t.api("POST", "/scheduled-workouts", { date, workoutId });

    const card = () => page.evaluate(() => {
        const el = document.getElementById("home-day-card");
        return { tappable: el.classList.contains("tappable"), role: el.getAttribute("role"),
            label: el.getAttribute("aria-label"), name: el.querySelector(".home-card-name")?.textContent.trim() };
    });
    // A tap on the card's name, away from its button.
    const tapCard = () => t.tap("#home-day-card .home-card-name");
    const onOverview = async id => {
        const ok = await t.waitFor(i => location.hash === `#/workouts/${i}?back=home` && !!document.getElementById("workout-start-btn")
            && document.querySelector('#bottom-nav [data-tab="home"]').classList.contains("active"), id);
        await t.settle();
        return ok;
    };
    async function selectDay(date) {
        // Run on a Sunday, tomorrow is next week's Monday: on a week first.
        if (!(await page.$(`.home-day.in-week[data-date="${date}"]`))) await t.scrollWeek(1);
        await t.tap(`.home-day.in-week[data-date="${date}"]`);
        await page.waitForSelector(`.home-day.in-week.selected[data-date="${date}"]`);
        await t.settle();
    }

    // 1. Nothing planned: not tappable
    await t.openHome();
    let c = await card();
    check("nothing planned: the card opens nothing", !c.tappable && c.role === null, JSON.stringify(c));
    await tapCard();
    await t.settle();
    const hash = await page.evaluate(() => location.hash);
    check("…and a tap stays on Home", hash === "#/home", hash);

    // 2. Today's plan: the card opens the workout's overview
    await plan(today, workout.id);
    await t.openHome();
    c = await card();
    check("today's plan: tappable, as a button", c.tappable && c.role === "button" && c.label === "Open Day: open the workout",
        JSON.stringify(c));
    await t.shot("home-card-open-01-planned");
    await tapCard();
    check("tapped: Open Day's overview, Home still lit", await onOverview(workout.id));

    // Its Start button still starts the workout, not the overview
    await t.openHome();
    await t.tap("#home-day-card .home-card-btn");
    await page.waitForSelector(".exercise-card.active");
    check("Start still starts it", await t.waitFor(() => location.hash.startsWith("#/live")));
    await t.settle();

    // 3. In progress: the card opens the overview (with Resume)
    await t.openHome();
    c = await card();
    check("in progress: tappable", c.tappable && c.name === "Open Day", JSON.stringify(c));
    await tapCard();
    check("tapped: the overview", await onOverview(workout.id));
    const resume = await page.$eval("#workout-start-btn", b => b.textContent.trim());
    check("…which says Resume Workout", resume === "Resume Workout", resume);

    // 4. Done: not tappable, View Summary still opens the summary
    await page.click("#workout-start-btn");
    await page.waitForSelector(".exercise-card.active");
    await t.settle();
    await t.logSet(60, 5);
    await page.click("#exercise-nav-next");
    await page.waitForSelector("#summary-finish-btn");
    await t.settle();
    await page.click("#summary-finish-btn");
    await page.waitForFunction(() => !document.querySelector("#summary-finish-btn"));
    await t.settle();
    await t.openHome();
    c = await card();
    check("done: the card opens nothing", !c.tappable && c.role === null, JSON.stringify(c));
    await t.tap("#home-day-card .home-card-btn");
    check("View Summary still opens the summary", await t.waitFor(() => /\/sessions\/\d+\?date=.*back=home/.test(location.hash)));

    // 5. A later day's plan: tappable too
    await plan(tomorrow, other.id);
    await t.openHome();
    await selectDay(tomorrow);
    c = await card();
    check("tomorrow's plan: tappable", c.tappable && c.name === "Later One", JSON.stringify(c));
    await tapCard();
    check("tapped: Later One's overview", await onOverview(other.id));
});
