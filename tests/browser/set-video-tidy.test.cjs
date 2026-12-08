/* Set videos go with their sets (utils/setVideo.js tidySetVideos, api.js
   onSetsDeleted), with the stand-in SetVideo plugin (healthStub.cjs, video):
   - the app's start runs the daily tidy-up: videos of sets that are gone
     (POST /sets/existing) and old drafts go; this account's other videos
     and another account's stay; once a day only;
   - any failure (the server unreachable) deletes nothing;
   - deleting a past session, or removing an exercise from one, tidies
     right after the server says yes; the question names the videos;
   - a workout in progress keeps its draft videos;
   - removing an exercise in the live workout names the filmed sets and
     deletes their videos;
   - Delete account deletes this account's videos on the phone. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");

run({ prefix: "setvideotidy", workoutName: "Tidy Day", exercises: 2 }, "#/home", async t => {
    const { page, check, workout } = t;
    const [bench, second] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const me = await t.api("GET", "/auth/me");
    const K = n => `a${me.id}-${n}`;
    const set = { weight: 80, reps: 5 };
    // P1: three bench sets and one of the second exercise; P2: one bench set.
    const p1 = await t.finishedSession(workout.id, [[bench, set], [bench, set], [bench, set], [second, set]]);
    const p2 = await t.finishedSession(workout.id, [[bench, set]]);
    const [a1, a2, a3] = (await t.api("GET", `/sessions/${p1.id}/sets`)).map(s => s.id);
    const [b1] = (await t.api("GET", `/sessions/${p2.id}/sets`)).map(s => s.id);
    // Another account's video on this phone, under one of this account's set ids.
    const OTHER = `a${me.id + 1000}-${a1}`;

    const V = (fn, ...args) => page.evaluate(async (src, args) => {
        const mod = await import(new URL("src/utils/setVideo.js", location.href).href);
        return new Function("V", "args", "return (" + src + ")(V, ...args)")(mod, args);
    }, fn.toString(), args);
    const stub = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__videoStub || {})));
    const keys = async () => Object.keys((await stub()).videos || {}).sort();
    const has = async key => (await keys()).includes(key);
    const addVideo = key => page.evaluate(k => { window.__videoStub.videos[k] = 100; }, key);
    const lists = () => page.evaluate(() => (window.__healthCalls || []).filter(c => c.plugin === "SetVideo" && c.method === "list").length);
    const sorted = a => [...a].sort();
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const today = () => page.evaluate(() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    });
    async function choose(label) {
        await page.waitForSelector(".action-menu-item");
        await page.$$eval(".action-menu-item", (items, label) => {
            const item = items.find(i => i.textContent === label);
            if (!item) throw new Error("no menu item " + label);
            item.click();
        }, label);
    }

    // --- The app starts: the daily tidy-up ---
    await installHealthStub(page, { video: { videos: {
        [K(a1)]: 100, [K(a2)]: 100, [K(b1)]: 100, [K(999999)]: 100, [K("draft-old")]: 100, [OTHER]: 100
    } } });
    await t.reloadAt("#/home");
    const tidied = await t.waitFor(k => !(k in window.__videoStub.videos), K(999999));
    check("app start: a deleted set's video and an old draft go",
        tidied && !(await has(K("draft-old"))), JSON.stringify(await keys()));
    check("…this account's sets that exist keep theirs; another account's video stays",
        eq(await keys(), sorted([K(a1), K(a2), K(b1), OTHER])), JSON.stringify(await keys()));
    check("…and the day is noted", (await page.evaluate(() => localStorage.getItem("fitness.videoTidiedOn"))) === await today());

    // --- Once a day ---
    await addVideo(K(888888));
    let before = await lists();
    let r = await V(V => V.tidySetVideosDaily());
    check("the daily tidy-up again the same day: doesn't run, the phone isn't asked",
        r === null && (await lists()) === before && await has(K(888888)), JSON.stringify(r));
    r = await V(V => V.tidySetVideos());
    check("…the tidy-up itself still runs: the gone set's video goes", eq(r, { deleted: 1 }) && !(await has(K(888888))), JSON.stringify(r));

    // --- A failure deletes nothing ---
    await addVideo(K(777777));
    await page.evaluate(() => {
        window.__realFetch = window.fetch;
        window.fetch = (url, options) => String(url).includes("/sets/existing")
            ? Promise.reject(new TypeError("Failed to fetch")) : window.__realFetch(url, options);
    });
    r = await V(V => V.tidySetVideos());
    check("server unreachable: nothing deleted", r === null && await has(K(777777)) && await has(K(a1)), JSON.stringify(r));
    await page.evaluate(() => { window.fetch = window.__realFetch; });

    // --- Deleting a past session tidies right after ---
    await V(async (V, id) => (await import(new URL("src/api.js", location.href).href)).deleteSession(id), p2.id);
    check("a past session deleted: its sets' videos go right after (and the failed one's)",
        await t.waitFor(k => !(k in window.__videoStub.videos), K(b1)) && await t.waitFor(k => !(k in window.__videoStub.videos), K(777777)),
        JSON.stringify(await keys()));

    // --- Removing an exercise from a past session ---
    await t.reloadAt(`#/workouts/${workout.id}/sessions/${p1.id}/edit?date=${p1.date}&exercise=${bench.id}`);
    await page.waitForFunction(n => {
        const title = document.querySelector(".exercise-card.active .exercise-card-title");
        return title && title.textContent === n && document.querySelector("#edit-session-back-btn");
    }, { timeout: 15000 }, bench.name);
    await t.settle();
    const badged = await page.$$eval(".exercise-card.active .set-input-row .set-input-num", ns => ns.map(n => n.classList.contains("has-video")));
    check("past session: the filmed sets are badged", eq(badged.slice(0, 3), [true, true, false]), JSON.stringify(badged));
    await page.click(".exercise-card.active .exercise-card-head .more-btn");
    await choose("Remove exercise");
    let msg = await t.confirmText();
    check("Remove names the videos that go", msg === `Remove ${bench.name}? The 3 sets you logged for it are deleted, and the videos of sets 1 and 2.`, msg);
    await t.shot("set-video-tidy-01-remove-past");
    await page.click(".modal-confirm");
    check("…removed: its sets' videos go; another account's stays",
        await t.waitFor(k => !k.split(",").some(x => x in window.__videoStub.videos), [K(a1), K(a2)].join(","))
            && eq(await keys(), [OTHER]), JSON.stringify(await keys()));

    // --- A workout in progress keeps its drafts ---
    // The remove's answer redraws the edit page, which notes its address:
    // let it land first, or the reload can open the edit page again.
    await t.settle();
    await t.reloadAt("#/workouts");
    await t.startWorkout();
    await t.settle();
    await addVideo(K("draft-row"));
    r = await V(V => V.tidySetVideos());
    check("a workout in progress: a draft video stays", eq(r, { deleted: 0 }) && await has(K("draft-row")), JSON.stringify(r));
    await page.evaluate(k => { delete window.__videoStub.videos[k]; }, K("draft-row"));

    // --- Removing an exercise in the live workout ---
    const ROWS = ".exercise-card.active .set-input-row";
    async function logSet(w, reps) {
        await page.click(".exercise-card.active .add-set-btn");
        const row = (await page.$$(ROWS)).pop();
        const posted = t.response("POST", /\/sets\?exerciseId=/);
        await (await row.$(".weight-input")).type(String(w));
        await (await row.$(".reps-input")).type(String(reps));
        await page.evaluate(() => document.activeElement.blur());
        const saved = await (await posted).json();
        await t.settle();
        return saved;
    }
    const l1 = await logSet(60, 8);
    const l2 = await logSet(62.5, 8);
    // Film the second logged set from its row's ⋮.
    const rows = await page.$$(ROWS);
    const filmedRow = await (async () => {
        for (const row of rows) if (await row.evaluate((r, id) => r._savedSet && r._savedSet.id === id, l2.id)) return row;
    })();
    const label = await filmedRow.$eval(".set-input-num", n => n.textContent.trim());
    await filmedRow.$eval(".set-input-more", b => b.click());
    await choose("Record video");
    await t.settle();
    check("live: the second logged set filmed", await has(K(l2.id)) && !(await has(K(l1.id))), JSON.stringify(await keys()));
    await page.click(".exercise-card.active .exercise-card-head .more-btn");
    await choose("Remove exercise");
    msg = await t.confirmText();
    check("Remove names the filmed set as its row shows it",
        msg === `Remove ${bench.name}? The 2 sets you logged for it are deleted, and the video of set ${label}.`, msg);
    await t.shot("set-video-tidy-02-remove-live");
    await page.click(".modal-confirm");
    check("…removed: the video goes with the set; another account's stays",
        await t.waitFor(k => !(k in window.__videoStub.videos), K(l2.id)) && eq(await keys(), [OTHER]), JSON.stringify(await keys()));

    // --- Delete account ---
    await page.evaluate(() => { location.hash = "#/settings/delete-account"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#delete-form");
    await t.settle();
    await addVideo(K(a3));
    await addVideo(K("draft-x"));
    // Logging out empties sessionStorage, the stand-in phone's memory, and
    // reloads: what's on the "phone" as the page goes is kept aside.
    await page.evaluate(() => window.addEventListener("pagehide", () =>
        localStorage.setItem("test.videosAtUnload", JSON.stringify(Object.keys(window.__videoStub.videos).sort()))));
    await page.type("#delete-password", "password123");
    await page.click("#delete-submit");
    await page.waitForSelector(".modal-confirm");
    await page.click(".modal-confirm");
    await page.waitForSelector("#auth-email", { timeout: 10000 });
    const left = await page.evaluate(() => JSON.parse(localStorage.getItem("test.videosAtUnload")));
    check("Delete account: every video of the account goes, another account's stays",
        eq(left, [OTHER]), JSON.stringify(left));
    check("…and the account's id is forgotten", (await page.evaluate(() => localStorage.getItem("fitness.videoAccount"))) === null);
});
