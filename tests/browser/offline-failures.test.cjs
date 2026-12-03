/* Changes that can't reach the server (no signal) or that it turns down
   say so and leave things as they were (api.js throws ApiError, as for a
   set): a reorder on a workout's page goes back to the old order, Remove
   from workout keeps the row, a new workout's Save can be pressed again,
   and a live workout whose last set goes keeps its session when the
   server won't delete it (so the next set goes into the same one). */
const { run } = require("./harness.cjs");

run({ prefix: "offline", workoutName: "Offline Day", exercises: 3 }, "#/workouts", async t => {
    const { page, check, workout } = t;

    // Requests to cut off, as with no signal: { method, pattern }.
    let cut = null;
    t.setOnRequest(function(req, url) {
        if (cut && req.method() === cut.method && cut.pattern.test(url)) {
            cut = null;
            req.abort("internetdisconnected");
            return true;
        }
        return false;
    });
    // The app's next call matching method and pattern gets `status`, made in the page.
    const failNext = (method, pattern, status) => page.evaluate((method, pattern, status) => {
        const real = window.fetch;
        window.fetch = (url, opts) => {
            if ((opts && opts.method || "GET") === method && new RegExp(pattern).test(String(url))) {
                window.fetch = real;
                return Promise.resolve(new Response("{}", { status, headers: { "Content-Type": "application/json" } }));
            }
            return real(url, opts);
        };
    }, method, pattern, status);
    const notice = text => t.waitFor(x => {
        const m = document.querySelector(".modal-message");
        return !!m && m.textContent.includes(x);
    }, text);
    const closeNotice = async () => {
        await page.click(".modal-confirm");
        await t.waitFor(() => !document.querySelector(".modal-message"));
        await t.settle();
    };
    const shownNames = () => page.$$eval("#exercise-list li.exercise-row .wd-row-name", els => els.map(e => e.textContent));
    const serverNames = async () => (await t.api("GET", `/workouts/${workout.id}/exercises`)).map(e => e.name);

    // 1. A reorder with no signal: a notice, and the old order back.
    await t.reloadAt(`#/workouts/${workout.id}`);
    await page.waitForSelector("#exercise-list .exercise-row:not(.row-placeholder)");
    await t.settle();
    const before = await shownNames();
    const rowCenter = n => page.$eval(`#exercise-list li.exercise-row:nth-child(${n}) .wd-row-name`, e => {
        const r = e.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    const a = await rowCenter(3), b = await rowCenter(1);
    let started = false;
    for (let press = 1; press <= 3 && !started; press++) {
        if (press > 1) await page.mouse.up();
        await t.settle();
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        for (let nudge = 0; nudge < 12 && !started; nudge++) {
            await page.mouse.move(a.x, a.y - (6 + nudge % 2));
            started = await t.waitFor(() => !!document.querySelector("#exercise-list .exercise-row.dragging"),
                undefined, { timeout: 250 });
        }
    }
    check("holding a row lifts it", started);
    cut = { method: "PATCH", pattern: /\/exercises\/order$/ };
    for (let i = 1; i <= 8; i++) await page.mouse.move(a.x, a.y + (b.y - 20 - a.y) * i / 8);
    await page.mouse.up();
    check("a reorder that can't be sent says so", await notice("Couldn't save the new order"));
    await t.shot("offline-failures-01-reorder");
    await closeNotice();
    let got = await shownNames();
    check("…and the old order is back on screen", JSON.stringify(got) === JSON.stringify(before), got.join(", "));
    got = await serverNames();
    check("…as on the server", JSON.stringify(got) === JSON.stringify(before), got.join(", "));

    // 2. Remove from workout, turned down: a notice, and the row stays.
    await new Promise(r => setTimeout(r, 450)); // taps are ignored just after a drag
    await page.click("#exercise-list li.exercise-row:nth-child(1) .more-btn");
    await page.waitForSelector(".action-menu-item");
    const items = await t.menuLabels();
    await page.click(`.action-menu-item:nth-child(${items.indexOf("Remove from workout") + 1})`);
    await page.waitForSelector(".modal-confirm");
    await failNext("DELETE", `/workouts/${workout.id}/exercises/\\d+$`, 500);
    await page.click(".modal-confirm");
    check("a removal the server turns down says so", await notice("Couldn't remove the exercise"));
    await closeNotice();
    check("…and the row stays", (await shownNames()).length === 3 && (await serverNames()).length === 3);

    // 3. Create Workout's Save with no signal: a notice, Save can be pressed
    // again, and pressing it with the signal back makes the workout.
    await t.reloadAt("#/workouts");
    await page.waitForSelector("#workouts-create-btn");
    await t.settle();
    await page.click("#workouts-create-btn");
    await page.waitForSelector("#cw-library .picker-select-row");
    await t.settle();
    await page.type("#new-workout-name", "Offline Made");
    await page.click("#cw-library .picker-select-row");
    await t.waitFor(() => {
        const d = document.getElementById("cw-dock");
        return d.classList.contains("shown") && getComputedStyle(d).transform === "none";
    });
    cut = { method: "POST", pattern: /\/workouts$/ };
    await page.click("#save-workout-btn");
    check("a Save that can't be sent says so", await notice("Couldn't save"));
    await t.shot("offline-failures-02-save");
    await closeNotice();
    check("…and Save can be pressed again", await page.$eval("#save-workout-btn", btn => !btn.disabled));
    check("…with nothing made", !(await t.api("GET", "/workouts")).some(w => w.name === "Offline Made"));
    await page.click("#save-workout-btn");
    check("pressed again: the workout is made",
        await t.waitFor(() => !document.getElementById("save-workout-btn")) &&
        (await t.api("GET", "/workouts")).some(w => w.name === "Offline Made"));
    await t.settle();

    // 4. A live workout's only set taken off, and the server won't delete the
    // emptied session: it stays, here and there, and the next set goes in it.
    await t.startWorkout();
    await t.settle();
    await t.logSet(60, 5);
    const live = await t.api("GET", "/sessions/unfinished");
    await failNext("DELETE", `/sessions/${live.id}$`, 500);
    const rows = ".exercise-card.active .set-input-row";
    const last = (await page.$$(rows)).pop();
    await (await last.$(".set-input-cancel")).click();
    await t.waitFor(n => document.querySelectorAll(".exercise-card.active .set-input-row.saved").length === n, 0);
    await t.settle();
    const still = await t.api("GET", "/sessions/unfinished");
    check("the session stays on the server", !!still && still.id === live.id);
    await t.logSet(62.5, 5);
    check("…and the next set goes into it (no other workout in progress)",
        !(await page.$(".modal-message")) && JSON.stringify(await t.liveSets()) === JSON.stringify(["62.5x5"]),
        (await t.liveSets()).join(","));
    const now = await t.api("GET", "/sessions/unfinished");
    check("…the same session", now && now.id === live.id);
});
