/* The live workout's exercise on the page (components/exerciseCard.js,
   views/activeWorkout.js): tabs with a number box and initials (the showing one light
   pink with its count), the exercise's number box before its name, no card
   around it, its sets in a box with + Add Set at the foot, and its notes in
   a box of their own (the note under Notes / Edit). Numbers follow a
   reorder. */
const { run } = require("./harness.cjs");

run({ prefix: "livelayout", workoutName: "Layout Day", exercises: 3 }, "#/home", async t => {
    const { page, check } = t;
    const exs = await t.api("GET", `/workouts/${t.workout.id}/exercises`);
    const startedAt = new Date(Date.now() - 3 * 86400000).toISOString();
    const s = await t.api("POST", `/workouts/${t.workout.id}/sessions`, { startedAt });
    for (const [w, r] of [[70, 8], [75, 6], [75, 5]]) {
        await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${exs[0].id}`, { weight: w, reps: r });
    }
    await t.api("POST", `/sessions/${s.id}/finish`, {});
    await t.api("PUT", `/exercises/${exs[0].id}/note`, { content: "Seat 4 · reverse grip\nBar in line with eyes" });

    await t.startWorkout();
    await page.waitForSelector(".exercise-card.active .set-input-row");
    await page.mouse.move(195, 700);
    await t.settle();
    const v = await page.evaluate(() => {
        const card = document.querySelector(".exercise-card.active");
        const cs = getComputedStyle(card);
        const box = card.querySelector(".exercise-sets-box");
        const notes = card.querySelector(".notes-box");
        return {
            pills: [...document.querySelectorAll("#exercise-pills .exercise-pill")].map(p => p.querySelector(".exercise-pill-num").textContent),
            initials: [...document.querySelectorAll("#exercise-pills .exercise-pill")].map(p => p.querySelector(".exercise-pill-name").textContent + "=" + p.getAttribute("aria-label")),
            activeCount: document.querySelector(".exercise-pill.active .exercise-pill-count").textContent,
            num: card.querySelector(".exercise-card-num").textContent,
            numBeforeName: card.querySelector(".exercise-card-num").getBoundingClientRect().right
                <= card.querySelector(".exercise-card-title").getBoundingClientRect().left,
            noCard: cs.borderTopStyle === "none" && cs.backgroundColor === "rgba(0, 0, 0, 0)",
            rowsInBox: box.querySelectorAll(".set-input-row").length,
            addInBox: !!box.querySelector(".add-set-btn"),
            note: notes && getComputedStyle(notes).display !== "none" ? notes.textContent : null,
            noteHead: notes ? getComputedStyle(notes, "::before").content + getComputedStyle(notes, "::after").content : "",
            fits: document.documentElement.scrollWidth <= 390
        };
    });
    check("tabs numbered 1, 2, 3", v.pills.join() === "1,2,3", v.pills.join());
    check("tabs show initials, the full name as their label", v.initials[0] === "BB=Barbell Bench Press - Medium Grip" && v.initials[1] === "3S=3/4 Sit-Up", v.initials.join(" | "));
    check("the showing tab has its count", v.activeCount === "0/3", v.activeCount);
    check("the exercise's number before its name", v.num === "1" && v.numBeforeName, JSON.stringify(v));
    check("no card around the exercise", v.noCard);
    check("its sets in a box with + Add Set at the foot", v.rowsInBox === 3 && v.addInBox, JSON.stringify(v));
    check("the note shows under Notes / Edit", v.note === "Seat 4 · reverse grip\nBar in line with eyes" && v.noteHead === `"Notes""Edit"`, JSON.stringify(v));
    check("fits at 390px", v.fits);
    await t.shot("live-layout");

    // Logging every set turns its tab's number green once another shows.
    for (let k = 0; k < 3; k++) {
        const row = (await page.$$(".exercise-card.active .set-input-row"))[k];
        await (await row.$(".set-input-num")).click(); // log last time's values
    }
    await t.waitFor(() => document.querySelectorAll(".exercise-card.active .set-input-row.saved").length === 3);
    await page.click("#exercise-nav-next");
    await t.settle();
    const done = await page.evaluate(() => {
        const p = document.querySelector("#exercise-pills .exercise-pill");
        return { done: p.classList.contains("done"), border: getComputedStyle(p.querySelector(".exercise-pill-num")).borderTopColor };
    });
    check("a done exercise's tab number is green", done.done && done.border !== "rgb(59, 39, 35)", JSON.stringify(done));
    const second = await page.$eval(".exercise-card.active .exercise-card-num", e => e.textContent);
    check("the next exercise is number 2", second === "2", second);
    await t.shot("live-layout-next");
});
