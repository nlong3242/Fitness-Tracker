/* Calendar › a Done entry's ⋮ › Delete (views/calendar.js
   deleteScheduleAction): the server deletes the session and undoes its
   calendar entry in one go, so the page sends just that one request, the
   entry leaves the day at once and no error shows. A planned entry's
   Delete still removes just the entry. Seeded on a past day, not today. */
const { run } = require("./harness.cjs");

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

run({ prefix: "caldel", workoutName: "Del Plan", exercises: 1 }, "#/home", async t => {
    const { page, check, workout } = t;
    const day = iso(new Date(Date.now() - 3 * 86400000));

    // That day: Del Done finished (a set logged), and Del Plan planned.
    const done = await t.api("POST", "/workouts", { name: "Del Done" });
    const ex = (await t.api("GET", `/workouts/${workout.id}/exercises`))[0];
    await t.api("POST", `/workouts/${done.id}/exercises/${ex.id}/link`);
    const s = await t.api("POST", `/workouts/${done.id}/sessions`);
    await t.api("POST", `/sessions/${s.id}/sets?exerciseId=${ex.id}`, { weight: 40, reps: 10 });
    await t.api("POST", `/sessions/${s.id}/finish`);
    await t.api("POST", "/scheduled-workouts", { date: day, workoutId: done.id, status: "COMPLETED", sessionId: s.id });
    await t.api("POST", "/scheduled-workouts", { date: day, workoutId: workout.id });

    const deletes = [];
    page.on("request", r => { if (r.method() === "DELETE") deletes.push(new URL(r.url()).pathname.replace(/^\/api/, "")); });

    await page.evaluate(d => { location.hash = `#/calendar/${d}`; }, day);
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#day-schedules .schedule-row, #cal-agenda .schedule-row");
    await t.settle();

    const rows = () => page.$$eval(".schedule-row", rs => rs.map(r => r.querySelector(".schedule-row-name").textContent.trim()));
    const errorShown = () => page.evaluate(() => { const b = document.getElementById("cal-error"); return !!b && !b.hidden; });
    const deleteRow = async name => {
        await page.evaluate(n => [...document.querySelectorAll(".schedule-row")]
            .find(r => r.querySelector(".schedule-row-name").textContent.trim() === n).querySelector(".more-btn").click(), name);
        await page.waitForSelector(".action-menu-item");
        await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent === "Delete").click());
        await page.waitForSelector(".modal-confirm");
        await page.click(".modal-confirm");
    };
    check("the day shows both", (await rows()).sort().join() === "Del Done,Del Plan", (await rows()).join());

    // The Done one: gone at once, no error, one request.
    await deleteRow("Del Done");
    check("Done entry: leaves the day at once", await t.waitFor(() =>
        ![...document.querySelectorAll(".schedule-row-name")].some(n => n.textContent.trim() === "Del Done")), (await rows()).join());
    await t.settle();
    check("…with no error", !(await errorShown()));
    check("…sending just the session's delete", deletes.join() === `/sessions/${s.id}`, deletes.join());
    const left = await t.api("GET", `/scheduled-workouts/by-date/${day}`);
    check("…the server has its entry gone too", !left.some(r => r.workoutId === done.id), JSON.stringify(left));

    // The planned one: just its entry.
    deletes.length = 0;
    await deleteRow("Del Plan");
    check("planned entry: leaves the day too", await t.waitFor(() => document.querySelectorAll(".schedule-row").length === 0), (await rows()).join());
    await t.settle();
    check("…no error, just the entry's delete", !(await errorShown()) && deletes.length === 1 && deletes[0].startsWith("/scheduled-workouts/"), deletes.join());
    await t.shot("calendar-delete-done");
});
