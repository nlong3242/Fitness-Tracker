/* A workout started with nothing logged yet (its session made at Start,
   with no sets) is in progress everywhere at once: Home's button, its card on the Workouts
   tab, its overview and today's plan on the calendar all say Resume, in
   green; the overview's has Home's live light and no ▶. */
const { run } = require("./harness.cjs");

run({ prefix: "resumeall", workoutName: "Resume Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const today = new Date().toLocaleDateString("en-CA");
    await t.api("POST", "/scheduled-workouts", { date: today, workoutId: workout.id });

    await t.startWorkout();
    const open = await t.api("GET", "/sessions/unfinished");
    const openSets = open ? await t.api("GET", `/sessions/${open.id}/sets`) : null;
    check("started, nothing logged: in progress on the server, with no sets",
        !!open && open.workoutId === workout.id && openSets.length === 0, JSON.stringify({ open, openSets }));

    // Home
    await page.click("#workout-home-btn");
    await page.waitForSelector("#home-greeting");
    await t.settle();
    const home = await page.evaluate(() => {
        const b = document.querySelector(".home-card-btn.live");
        return b && { text: b.textContent.trim(), bg: getComputedStyle(b).backgroundColor };
    });
    check("Home: Resume, green", !!home && home.text === "Resume Resume Day", JSON.stringify(home));

    // Workouts tab
    await page.click('#bottom-nav [data-tab="workouts"]');
    check("Workouts: the card says Resume Workout",
        await t.waitFor(n => { const b = document.querySelector(`[aria-label="Resume ${n}"]`); return !!b && b.classList.contains("live"); }, workout.name));

    // Its overview: as Home's
    await page.evaluate(n => [...document.querySelectorAll(".workout-card")]
        .find(c => c.querySelector(`[aria-label="Resume ${n}"]`)).click(), workout.name);
    await page.waitForSelector("#workout-start-btn");
    await t.settle();
    const wd = await page.$eval("#workout-start-btn", b => {
        const dot = getComputedStyle(b, "::before");
        return { text: b.textContent.trim(), live: b.classList.contains("live"), bg: getComputedStyle(b).backgroundColor,
            dot: dot.content !== "none" && dot.content !== "" && dot.width === "9px", glyph: !!b.querySelector(".play-glyph") };
    });
    check("overview: Resume Workout, the same green as Home's, with the live light and no ▶",
        wd.text === "Resume Workout" && wd.live && wd.bg === home.bg && wd.dot && !wd.glyph, JSON.stringify({ wd, home: home.bg }));
    await t.shot("resume-overview");

    // Today's plan on the calendar
    await page.click("#workout-back-btn");
    await page.waitForSelector(".workout-card");
    await page.click('#bottom-nav [data-tab="calendar"]');
    await page.waitForSelector(".schedule-row");
    await t.settle();
    const cal = await page.$eval('.schedule-row [data-action="start"]', b => ({ text: b.textContent.trim(), live: b.classList.contains("live"),
        bg: getComputedStyle(b).backgroundColor }));
    check("calendar: today's plan says Resume, green", cal.text === "Resume" && cal.live && cal.bg === home.bg, JSON.stringify(cal));
});
