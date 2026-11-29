/* The Workouts tab (views/workouts.js): a card per workout with its type
   tag, exercise count and when it was last done, and a full-width Start
   (Resume for the one in progress, + Add exercises for an empty one).
   No Back; Create is the + in the corner. A workout's type is picked on
   its page (and on Create Workout) and shows on its card. */
const { run } = require("./harness.cjs");

run({ prefix: "wtab", workoutName: "Push Day", exercises: 2 }, "#/home", async t => {
    const { page, check, workout } = t;

    // Push Day finished once, Pull Day never done, Mobility empty.
    const [first] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const done = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
    await t.api("POST", `/sessions/${done.id}/sets?exerciseId=${first.id}`, first.logType === "REPS" ? { reps: 8 } : { weight: 50, reps: 8 });
    await t.api("POST", `/sessions/${done.id}/finish`, {});
    const pull = await t.api("POST", "/workouts", { name: "Pull Day", type: "PULL" });
    await t.api("POST", `/workouts/${pull.id}/exercises/${first.id}/link`);
    await t.api("POST", "/workouts", { name: "Mobility" });

    const cardText = name => page.$$eval(".workout-card", (cards, n) => {
        const card = cards.find(c => c.querySelector(".workout-row-name").textContent === n);
        if (!card) return null;
        const tag = card.querySelector(".type-tag");
        const btn = card.querySelector(".workout-card > button");
        return {
            tag: tag ? tag.textContent : null,
            chips: [...card.querySelectorAll(".chip")].map(c => c.textContent),
            button: btn ? btn.textContent.replace(/›/g, "").trim() : null,
            live: btn ? btn.classList.contains("live") : false
        };
    }, name);

    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-card");
    await t.settle();

    check("no Back on the tab", !(await page.$("#workouts-back-btn")) && !(await page.$(".back-link")));
    check("a + in the corner", !!(await page.$(".tab-head #workouts-create-btn svg")));
    const label = await page.$eval("#workouts-label", e => e.textContent.replace(/\s+/g, " ").trim());
    check("labelled with how many", label === "My workouts 3", label);

    const push = await cardText("Push Day");
    check("done today: says so", push.chips.join("|") === "2 exercises|Done today", push.chips.join("|"));
    check("no type: no tag", push.tag === null, push.tag);
    check("a Start Workout across the card", push.button === "Start Workout" && !push.live, push.button);
    const pullCard = await cardText("Pull Day");
    check("never done: says so", pullCard.chips.join("|") === "1 exercise|Never done", pullCard.chips.join("|"));
    check("a type given at create: its tag", pullCard.tag === "Pull", pullCard.tag);
    const empty = await cardText("Mobility");
    check("empty: no exercises, + Add exercises", empty.chips.join("|") === "No exercises" && empty.button === "+ Add exercises",
        JSON.stringify(empty));

    // The ⋮ is plain: no box drawn around it.
    const box = await page.$eval(".workout-card .more-box", b => getComputedStyle(b).borderTopStyle);
    check("a plain ⋮", box === "none", box);

    // + Add exercises opens the picker for that workout, not the workout.
    await page.evaluate(() => [...document.querySelectorAll(".workout-card")]
        .find(c => c.textContent.includes("Mobility")).querySelector(".workout-card-add").click());
    await page.waitForSelector("#picker-cancel-btn");
    check("+ Add exercises: the picker", true);
    await t.settle();
    await page.click("#picker-cancel-btn");
    await page.waitForSelector(".workout-card");

    // Pick a type on the workout's page: saved, and on the card.
    await t.tap(".workout-card .workout-row-text");
    await page.waitForSelector("#workout-type-btn");
    const before = await page.$eval("#workout-type-btn", b => b.textContent.trim());
    check("the page shows Uncategorised until chosen", before.startsWith("Uncategorised"), before);
    // A drop-down list laid over the tag: a tap on the tag lands on it.
    const covers = await page.evaluate(() => {
        const r = document.getElementById("workout-type-btn").getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).id;
    });
    check("a tap on the tag opens the list", covers === "workout-type-btn-select", covers);
    const options = await page.$$eval("#workout-type-btn-select option", os => os.map(o => o.textContent));
    check("16 choices, Uncategorised first", options.length === 16 && options[0] === "Uncategorised" && options[1] === "Full body", options.join(","));
    check("the current one is chosen", await page.$eval("#workout-type-btn-select", s => s.value) === "UNCATEGORISED");
    const saved = page.waitForResponse(r => r.request().method() === "PATCH" && /\/workouts\/\d+$/.test(r.url()));
    await page.select("#workout-type-btn-select", "PUSH");
    await saved;
    const after = await page.$eval("#workout-type-btn", b => b.textContent.trim());
    check("the page shows it", after.startsWith("Push"), after);
    await t.shot("workouts-type-chip");
    const server = (await t.api("GET", "/workouts")).find(w => w.id === workout.id);
    check("saved", server.type === "PUSH", server.type);
    await page.click("#workout-back-btn");
    await page.waitForSelector(".workout-card");
    check("its card shows it", (await cardText("Push Day")).tag === "Push");

    // Opening it again shows the saved one.
    await t.tap(".workout-card .workout-row-text");
    await page.waitForSelector("#workout-type-btn");
    check("reopened: Push chosen", (await page.$eval("#workout-type-btn-select", s => s.value)) === "PUSH"
        && (await page.$eval("#workout-type-btn", b => b.textContent.trim())).startsWith("Push"));

    // In progress: Resume, green.
    await page.click("#workout-start-btn");
    await page.waitForSelector(".exercise-card.active");
    await t.settle();
    await page.click(".back-link"); // Home (no tab bar during a workout)
    await page.waitForSelector("#home-day-card");
    await page.click('#bottom-nav [data-tab="workouts"]');
    await page.waitForSelector(".workout-card");
    await t.settle();
    const live = await cardText("Push Day");
    check("in progress: Resume Workout, green", live.button === "Resume Workout" && live.live, JSON.stringify(live));
    await t.shot("workouts-tab");

    // Create Workout: a type field, saved with the workout.
    await page.click("#workouts-create-btn");
    await page.waitForSelector("#new-workout-type");
    await page.type("#new-workout-name", "Arm Day");
    await page.select("#new-workout-type-select", "ARMS");
    check("the field shows it", (await page.$eval("#new-workout-type", b => b.textContent.trim())).startsWith("Arms"));
    await t.shot("workouts-create");
    // Save shows once an exercise is ticked in the library under the list.
    await page.waitForSelector("#cw-library .picker-select-row");
    await page.evaluate(() => document.querySelector("#cw-library .picker-select-row").click());
    await page.waitForSelector(".cw-save-footer.shown #save-workout-btn:not([disabled])");
    // The Save bar slides up: press it once it has stopped, or the press
    // lands on the row under where it's heading.
    await t.waitFor(() => getComputedStyle(document.querySelector(".cw-save-footer .picker-action-bar")).transform === "none");
    await t.settle();
    const created = page.waitForResponse(r => r.request().method() === "POST" && /\/workouts$/.test(r.url()));
    await page.click("#save-workout-btn");
    await created;
    await page.waitForSelector("#workout-type-btn");
    const made = (await t.api("GET", "/workouts")).find(w => w.name === "Arm Day");
    check("created with its type", made && made.type === "ARMS", made && made.type);
});
