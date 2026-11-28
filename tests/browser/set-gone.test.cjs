/* The server answers 404 for a set or workout that's gone (deleted on
   another device): components/setInputRow.js and api.js deleteSet. The
   live workout's session is discarded elsewhere while this page is open:
   - the next set's 404 starts a new session and saves it there, once,
     with no "Not saved" (and no endless retries);
   - editing a set that went with it saves it afresh in the new session;
   - deleting a set that's already gone counts as deleted, not "Not deleted".
   The 404s are answered here as the server answers them (so this also runs
   against a backend from before it did). */
const { run } = require("./harness.cjs");

run({ prefix: "setgone", workoutName: "Gone Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, api, workout } = t;
    const rows = ".exercise-card.active .set-input-row";
    const failedRows = () => page.$$eval(rows, rs => rs.filter(r => r.classList.contains("save-failed")).map(r => r.textContent.trim()));
    // Node-side wait (the server or the counts), true once fn() is.
    const poll = async fn => {
        for (let i = 0; i < 100; i++) { if (await fn()) return true; await new Promise(r => setTimeout(r, 100)); }
        return false;
    };
    const counts = { POST: 0, PUT: 0, DELETE: 0, sessions: 0 };
    let goneSession = null;
    const goneSets = new Set();
    t.setOnRequest((req, url) => {
        const m = req.method();
        if (m === "POST" && /\/workouts\/\d+\/sessions$/.test(url)) counts.sessions++;
        const gone = (m === "POST" && goneSession && url.includes(`/sessions/${goneSession}/sets`))
            || ((m === "PUT" || m === "DELETE") && [...goneSets].some(id => new RegExp(`/sets/${id}$`).test(url)));
        if (!gone) return false;
        counts[m]++;
        req.respond({ status: 404, headers: { "Access-Control-Allow-Origin": "*" }, contentType: "application/json",
            body: JSON.stringify({ errors: [{ message: "Not found" }] }) });
        return true;
    });

    await t.startWorkout();
    await t.logSet(60, 5);
    await t.logSet(62, 5);
    const first = await api("GET", "/sessions/unfinished");
    const firstSets = await api("GET", `/sessions/${first.id}/sets`);
    check("(two sets logged in a session)", firstSets.length === 2, String(firstSets.length));

    // Another device discards the workout.
    await api("DELETE", `/sessions/${first.id}`);
    goneSession = first.id;
    counts.sessions = 0;
    firstSets.forEach(s => goneSets.add(s.id));

    // 1. A new set: its 404 starts a new session and the set lands there.
    await t.logSet(65, 3);
    const second = await api("GET", "/sessions/unfinished");
    check("a set for a gone workout starts a new one, once", second && second.id !== first.id && counts.POST === 1 && counts.sessions === 1,
        JSON.stringify({ second: second && second.id, counts }));
    check("…and is saved there", (await api("GET", `/sessions/${second.id}/sets`)).map(s => `${s.weight}x${s.reps}`).join() === "65x3");
    check("…with no Not saved", (await failedRows()).length === 0, (await failedRows()).join());

    // 2. Editing a set that went with the old workout: saved afresh.
    const firstRow = (await page.$$(rows))[0];
    const weight = await firstRow.$(".weight-input");
    await weight.evaluate(e => { e.focus(); e.value = ""; });
    await weight.type("61");
    await page.evaluate(() => document.activeElement.blur());
    check("editing a gone set saves it again in the new workout", await poll(async () =>
        (await api("GET", `/sessions/${second.id}/sets`)).some(s => s.weight === 61 && s.reps === 5)), JSON.stringify(counts));
    await t.settle();
    check("…after one 404", counts.PUT === 1, String(counts.PUT));
    check("…with no Not saved", (await failedRows()).length === 0, (await failedRows()).join());

    // 3. Emptying the other gone set's reps deletes it: already gone is fine.
    const secondRow = (await page.$$(rows))[1];
    const reps = await secondRow.$(".reps-input");
    await reps.evaluate(e => { e.focus(); e.value = ""; e.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.evaluate(() => document.activeElement.blur());
    check("deleting a gone set: asked once", await poll(() => counts.DELETE === 1), JSON.stringify(counts));
    await t.settle();
    check("…counts as deleted, no Not deleted", (await failedRows()).length === 0, (await failedRows()).join());
    check("…and only one new workout in all", counts.sessions === 1, String(counts.sessions));
    await t.shot("set-gone");
});
