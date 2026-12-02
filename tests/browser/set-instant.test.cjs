/* Logging a set is instant (components/setInputRow.js): with a slow server
   (the answers held back in the page, like the server far away), the row
   shows logged and rest starts at once, and the set gets its id once the
   server answers. A change made while a save is on its way is saved after
   it; a failed save takes the row back (Not saved, ↻) and ↻ saves it; Finish
   waits for a set still on its way and finishes with it in. */
const { run } = require("./harness.cjs");

run({ prefix: "instant", workoutName: "Instant Day", exercises: 1, restSeconds: 45 }, "#/workouts", async t => {
    const { page, check } = t;
    await t.startWorkout();
    await t.settle();

    // Set saves (not reads) held back by __setDelay ms; __failNextSet makes
    // the next new set fail as with no signal.
    await page.evaluate(() => {
        const real = window.fetch;
        window.__setDelay = 0;
        window.__failNextSet = false;
        window.fetch = async (url, opts) => {
            const method = (opts && opts.method) || "GET";
            if (method !== "GET" && /\/sets(\?|\/|$)/.test(String(url))) {
                if (window.__setDelay) await new Promise(r => setTimeout(r, window.__setDelay));
                if (method === "POST" && window.__failNextSet) {
                    window.__failNextSet = false;
                    throw new TypeError("Failed to fetch");
                }
            }
            return real(url, opts);
        };
    });
    const delay = ms => page.evaluate(ms => { window.__setDelay = ms; }, ms);

    const rows = () => page.$$(".exercise-card.active .set-input-row");
    const addSet = () => page.click(".exercise-card.active .add-set-btn");
    async function fillRow(index, weight, reps) {
        const row = (await rows())[index];
        for (const [sel, v] of [[".weight-input", weight], [".reps-input", reps]]) {
            const box = await row.$(sel);
            await box.click();
            await box.evaluate(el => { el.value = ""; el.dispatchEvent(new Event("input", { bubbles: true })); });
            await box.type(String(v));
        }
        await page.evaluate(() => document.activeElement.blur());
    }
    // A moment after the tap: well inside the held-back answer.
    const soon = () => page.evaluate(() => new Promise(r => setTimeout(r, 100)));
    const rowState = i => page.evaluate(i => {
        const r = document.querySelectorAll(".exercise-card.active .set-input-row")[i];
        return {
            saved: r.classList.contains("saved"),
            failed: r.classList.contains("save-failed"),
            error: r.querySelector(".set-input-error").textContent,
            id: r._savedSet ? r._savedSet.id ?? null : null,
            pending: !!(r._savedSet && r._savedSet.pending)
        };
    }, i);
    // The row has the set's id: the app has read the server's answer, which
    // can come a moment after the server has the set.
    const rowHasId = i => t.waitFor(i => {
        const r = document.querySelectorAll(".exercise-card.active .set-input-row")[i];
        return !!(r._savedSet && r._savedSet.id != null && !r._savedSet.pending);
    }, i);
    const restTime = () => page.$eval("#rest-timer-btn .rest-ring-time", el => el.textContent);
    const serverSets = async () => {
        const live = await t.api("GET", "/sessions/unfinished");
        if (!live) return [];
        return (await t.api("GET", `/sessions/${live.id}/sets`)).map(s => `${s.weight}x${s.reps}`);
    };
    // The server's sets, once they're as expected (the saves take a moment).
    async function serverHas(want) {
        let got;
        for (let i = 0; i < 40; i++) {
            got = (await serverSets()).join(",");
            if (got === want) return true;
            await new Promise(r => setTimeout(r, 100));
        }
        return got;
    }

    // 1. Logged at once, before the server answers; rest starts at the tap
    await delay(1500);
    await addSet();
    await fillRow(0, 60, 5);
    await soon();
    let s = await rowState(0);
    check("logged at once: the row shows logged", s.saved && !s.failed, JSON.stringify(s));
    check("…still on its way (pending, no id yet)", s.pending && s.id === null, JSON.stringify(s));
    check("…rest started at the tap", (await restTime()) === "00:45" || (await restTime()) === "00:44", await restTime());
    check("…the server doesn't have it yet", (await serverSets()).length === 0);
    await t.shot("set-instant-01-logged-at-once");
    check("once the server answers: the set has its id", await t.waitFor(() => {
        const r = document.querySelectorAll(".exercise-card.active .set-input-row")[0];
        return r._savedSet && r._savedSet.id != null && !r._savedSet.pending;
    }));
    check("…and the server has it", (await serverHas("60x5")) === true);

    // 2. Changed while its save is on its way: saved after it
    await addSet();
    await fillRow(1, 60, 5);
    await soon();
    await fillRow(1, 60, 6);
    check("a change on the way: the server ends with the new numbers, one set", (await serverHas("60x5,60x6")) === true,
        (await serverSets()).join(","));
    await rowHasId(1);
    s = await rowState(1);
    check("…the row logged with its id", s.saved && s.id !== null && !s.pending, JSON.stringify(s));

    // 3. A failed save: logged at first, then back to Not saved with ↻
    await delay(300);
    await page.evaluate(() => { window.__failNextSet = true; });
    await addSet();
    await fillRow(2, 70, 3);
    await soon();
    check("failing save: logged at first", (await rowState(2)).saved);
    check("…then Not saved, with the retry", await t.waitFor(() => {
        const r = document.querySelectorAll(".exercise-card.active .set-input-row")[2];
        return r.classList.contains("save-failed") && !r.classList.contains("saved");
    }), JSON.stringify(await rowState(2)));
    s = await rowState(2);
    check("…says Not saved, no set kept", /Not saved/.test(s.error) && s.id === null && !s.pending, JSON.stringify(s));
    check("…the server doesn't have it", (await serverSets()).join(",") === "60x5,60x6");
    await t.shot("set-instant-02-failed");
    await page.click(".exercise-card.active .set-input-row.save-failed .set-input-retry");
    check("↻ saves it", (await serverHas("60x5,60x6,70x3")) === true, (await serverSets()).join(","));
    await rowHasId(2);
    s = await rowState(2);
    check("…the row logged again", s.saved && !s.failed && s.id !== null, JSON.stringify(s));

    // 3b. ✕ on a set still on its way: waits for its id, then deletes it
    await delay(1000);
    await addSet();
    await fillRow(3, 99, 9);
    await soon();
    await (await (await rows())[3].$(".set-input-cancel")).click();
    check("✕ on its way: the row goes", await t.waitFor(() =>
        document.querySelectorAll(".exercise-card.active .set-input-row").length === 3, null, { timeout: 5000 }));
    check("…and the set it became is deleted on the server", (await serverHas("60x5,60x6,70x3")) === true,
        (await serverSets()).join(","));

    // 4. Finish right after logging: waits for the set and finishes with it
    const live = await t.api("GET", "/sessions/unfinished");
    await delay(1500);
    await addSet();
    await fillRow(3, 80, 2);
    await soon();
    for (let i = 0; i < 4 && !(await page.$("#summary-finish-btn")); i++) {
        await page.click("#exercise-nav-next");
        await soon();
    }
    await page.waitForSelector("#finish-rows .finish-row");
    const sets = await page.$eval(".finish-stats .stat-value", e => e.textContent.trim());
    check("the review counts the set on its way", sets === "4", sets);
    await page.click("#summary-finish-btn");
    check("Finish: the summary", await t.waitFor(() => !!document.querySelector(".summary-exercise-card"), null, { timeout: 15000 }));
    const finished = (await t.api("GET", `/sessions/${live.id}/sets`)).map(x => `${x.weight}x${x.reps}`).join(",");
    check("…finished with the set that was on its way", finished === "60x5,60x6,70x3,80x2", finished);
    check("…nothing left in progress", (await t.api("GET", "/sessions/unfinished")) === null);
});
