/* A workout's overview (views/workoutDetail.js): ‹ Workouts, the type tag,
   Exercises / Last done / Took in one card, Start, the exercises in one
   card (number, name, category · equipment, ⋮) and + Add Exercise (Past
   sessions is in the ⋮); an empty workout says so. */
const { run } = require("./harness.cjs");

run({ prefix: "overview", workoutName: "Over Day", exercises: 2 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    // A session that took 32:10, finished just now
    const startedAt = new Date(Date.now() - (32 * 60 + 10) * 1000).toISOString();
    const s = await t.api("POST", `/workouts/${workout.id}/sessions`, { startedAt });
    await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${bench.id}`, { weight: 80, reps: 5 });
    await t.api("POST", `/sessions/${s.id}/finish`, {});
    const empty = await t.api("POST", "/workouts", { name: "Empty Day" });

    const open = async id => {
        await page.evaluate(h => { location.hash = h; }, `#/workouts/${id}`);
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await page.waitForSelector("#workout-back-btn");
    };

    await open(workout.id);
    await page.waitForSelector("#exercise-list .exercise-row:not(.row-placeholder)");
    await t.waitFor(() => document.getElementById("wd-took").textContent !== "–");
    await t.settle();
    const v = await page.evaluate(() => ({
        back: document.getElementById("workout-back-btn").textContent.trim(),
        count: document.getElementById("wd-count").textContent,
        last: document.getElementById("wd-last").textContent,
        took: document.getElementById("wd-took").textContent,
        label: document.getElementById("wd-exercises-label").textContent,
        rows: [...document.querySelectorAll("#exercise-list .exercise-row")].map(r => ({
            num: r.querySelector(".wd-num").textContent,
            name: r.querySelector(".wd-row-name").textContent,
            sub: r.querySelector(".wd-sub")?.textContent,
            plain: !!r.querySelector(".more-btn.plain")
        })),
        start: document.getElementById("workout-start-btn").textContent.trim(),
        fits: document.documentElement.scrollWidth <= 390
    }));
    check("Back says Workouts", v.back === "Workouts", v.back);
    check("Exercises 2, Last done Today, Took 32:10 (32:11 if setup ran a second slow)", v.count === "2" && v.last === "Today" && ["32:10", "32:11"].includes(v.took), JSON.stringify(v));
    check("Exercises 2 · Hold to reorder", v.label.replace(/\s+/g, " ").trim() === "Exercises 2Hold to reorder", v.label);
    check("rows: number, name, category · equipment, plain ⋮",
        v.rows.length === 2 && v.rows[0].num === "1" && v.rows[0].name === bench.name && v.rows[0].sub === "Chest · Barbell" && v.rows.every(r => r.plain),
        JSON.stringify(v.rows));
    check("▶ Start Workout", v.start === "Start Workout", v.start);
    check("fits at 390px", v.fits);
    await t.shot("workout-overview");

    check("no Past sessions row (it's in the ⋮)", (await page.$("#workout-past-btn")) === null);

    // In progress: Resume, as on Home and the calendar, and it goes back in.
    const liveSession = await t.api("POST", `/workouts/${workout.id}/sessions`, { startedAt: new Date().toISOString() });
    await t.api("POST", `/sessions/${liveSession.id}/sets?exerciseId=${bench.id}`, { weight: 60, reps: 8 });
    await open(workout.id);
    const resume = await page.$eval("#workout-start-btn", b => ({ text: b.textContent.trim(), live: b.classList.contains("live"), off: b.disabled }));
    check("in progress: ▶ Resume Workout", resume.text === "Resume Workout" && resume.live && !resume.off, JSON.stringify(resume));
    await t.tap("#workout-start-btn");
    check("Resume goes back into the workout", await t.waitFor(() => !!document.getElementById("workout-home-btn")));
    await t.api("POST", `/sessions/${liveSession.id}/finish`, {});

    // An empty workout
    await open(empty.id);
    await page.waitForSelector("#exercise-list-empty:not([hidden])");
    const e = await page.evaluate(() => ({
        text: document.getElementById("exercise-list-empty").textContent.trim(),
        list: document.getElementById("exercise-list").hidden,
        start: document.getElementById("workout-start-btn").disabled,
        last: document.getElementById("wd-last").textContent,
        took: document.getElementById("wd-took").textContent
    }));
    check("empty: says so, no list, Start off", e.text.startsWith("No exercises yet") && e.list && e.start, JSON.stringify(e));
    check("empty: never done, no time", e.last === "Never" && e.took === "–", JSON.stringify(e));
    await t.shot("workout-overview-empty");
});
