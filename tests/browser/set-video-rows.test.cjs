/* A set row's video (components/setRowVideo.js) on the live workout, with
   the stand-in SetVideo plugin (healthStub.cjs, video):
   - in a browser the row keeps its ×; in the app a ⋮ takes its place, the
     boxes keeping their width;
   - ⋮ on a set: Record / Choose / Delete set; recording keeps the video
     under the set's id and badges the set number; with a video: Play,
     Share, Replace, Delete video, Delete set;
   - a row filmed before its numbers: the video waits under a draft key,
     survives a reload (drafts.js) and moves to the set once it saves;
   - a set emptied (deleted, the row kept) takes its video back to a
     draft key, and the next set the row saves gets it;
   - Delete video / Delete set (with a video) ask first, and delete the
     video; a set without one goes at once, as × did;
   - a video chosen from Photos: "Adding video… 45%" with a bar while it
     comes over, gone once it's kept;
   - the camera refused: the row says so and offers Settings. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");

run({ prefix: "setvideorows", workoutName: "Video Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    // Video keys name the account: "a<id>-<set>".
    const me = await t.api("GET", "/auth/me");
    const K = id => `a${me.id}-${id}`;
    // Last time: three sets, so the card opens with three rows.
    await t.finishedSession(workout.id, [
        [bench, { weight: 80, reps: 5 }], [bench, { weight: 80, reps: 5 }], [bench, { weight: 80, reps: 5 }]
    ]);
    const ROWS = ".exercise-card.active .set-input-row";
    const stub = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__videoStub || {})));
    const setStub = patch => page.evaluate(p => Object.assign(window.__videoStub, p), patch);
    const videoKeys = async () => Object.keys((await stub()).videos || {}).sort();
    const row = async n => (await page.$$(ROWS))[n];
    const badges = () => page.$$eval(ROWS, rs => rs.map(r => r.querySelector(".set-input-num").classList.contains("has-video")));
    // Opens row n's ⋮; gives the menu's labels.
    async function menu(n) {
        await (await row(n)).$eval(".set-input-more", b => b.click());
        await page.waitForSelector(".action-menu");
        return page.$$eval(".action-menu-item", items => items.map(i => i.textContent));
    }
    async function pick(label) {
        await page.$$eval(".action-menu-item", (items, label) => items.find(i => i.textContent === label).click(), label);
        await t.settle();
    }
    async function modal(button) {
        await page.waitForSelector(".modal-overlay");
        const text = await page.$eval(".modal-message", m => m.textContent);
        await page.$$eval(".modal-overlay button", (bs, label) => bs.find(b => b.textContent === label).click(), button);
        await t.settle();
        return text;
    }
    // Types weight and reps into row n and waits for the set to save.
    async function logSet(n, w, r) {
        const it = await row(n);
        await (await it.$(".weight-input")).type(String(w));
        await (await it.$(".reps-input")).type(String(r));
        const posted = t.response("POST", /\/sets\?exerciseId=/);
        await page.evaluate(() => document.activeElement.blur());
        const set = await (await posted).json();
        await t.settle();
        return set;
    }

    // --- A browser: the × as before ---
    await t.startWorkout();
    await t.settle();
    let parts = await page.$eval(ROWS, r => ({ cancel: !!r.querySelector(".set-input-cancel"), more: !!r.querySelector(".set-input-more") }));
    check("browser: the row keeps its ×, no ⋮", parts.cancel && !parts.more, JSON.stringify(parts));
    const boxWidth = await page.$eval(ROWS + " .weight-input", b => Math.round(b.getBoundingClientRect().width));

    // --- The app ---
    await installHealthStub(page, { video: {} });
    await t.reloadAt("#/workouts");
    await t.startWorkout();
    await t.settle();
    parts = await page.$eval(ROWS, r => {
        const more = r.querySelector(".set-input-more");
        const box = more && more.getBoundingClientRect();
        return { cancel: !!r.querySelector(".set-input-cancel"), more: !!more, moreW: box && Math.round(box.width), moreH: box && Math.round(box.height),
            kg: Math.round(r.querySelector(".weight-input").getBoundingClientRect().width),
            right: Math.round(r.getBoundingClientRect().right), screen: window.innerWidth };
    });
    check("app: a ⋮ in the ×'s place, as narrow, a tall tap area", !parts.cancel && parts.more && parts.moreW === 20 && parts.moreH >= 44, JSON.stringify(parts));
    check("…the boxes keep their width, the row on screen", parts.kg === boxWidth && parts.right <= parts.screen, `${boxWidth} → ${JSON.stringify(parts)}`);

    // Set 1 logged, then filmed
    const set1 = await logSet(0, 80, 5);
    let labels = await menu(0);
    check("⋮ on a set with no video: Record, Choose, Delete set", JSON.stringify(labels) === JSON.stringify(["Record video", "Choose video", "Delete set"]), JSON.stringify(labels));
    await t.shot("set-video-01-menu");
    await pick("Record video");
    check("recorded: kept under the set's id", JSON.stringify(await videoKeys()) === JSON.stringify([K(set1.id)]), JSON.stringify(await videoKeys()));
    check("…its number gets the camera badge", JSON.stringify(await badges()) === "[true,false,false]", JSON.stringify(await badges()));
    await t.shot("set-video-02-badge");

    labels = await menu(0);
    check("⋮ with a video: Play, Share, Replace, Delete video, Delete set",
        JSON.stringify(labels) === JSON.stringify(["Play video", "Share video", "Replace video", "Delete video", "Delete set"]), JSON.stringify(labels));
    await t.shot("set-video-03-menu-video");
    await pick("Play video");
    check("Play: the set's video full screen", JSON.stringify((await stub()).played) === JSON.stringify([K(set1.id)]), JSON.stringify((await stub()).played));
    await menu(0);
    await pick("Share video");
    check("Share: the share sheet with it", JSON.stringify((await stub()).sharedKeys) === JSON.stringify([K(set1.id)]));
    {
        const shareDay = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
        const n = new Date();
        const today = `${n.getFullYear()}-${n.getMonth() + 1}-${n.getDate()}`;
        const names = (await stub()).sharedNames;
        check("…under a readable name (exercise, set, today), not the key",
            JSON.stringify(names) === JSON.stringify([`${bench.name} - Set 1 - ${shareDay(today)}`]), JSON.stringify(names));
    }

    // Photos handing it over: held at 45% so the bar can be seen.
    await setStub({ bytes: 2222, pickProgress: [0, 0.45, 1], pickHold: true });
    await menu(0);
    await pick("Replace video");
    let text = await modal("Choose one");
    const shown = await t.waitFor(() => /45%/.test((document.getElementById("video-progress") || {}).textContent || ""));
    const bar = shown && await page.$eval("#video-progress", b => ({
        text: b.textContent.replace(/\s+/g, " ").trim(), fill: b.querySelector(".video-progress-fill").style.width,
        top: Math.round(b.getBoundingClientRect().top) }));
    check("choosing from Photos: \"Adding video… 45%\" with a bar while it comes over",
        shown && bar.text === "Adding video… 45%" && bar.fill === "45%" && bar.top >= 8 && bar.top < 40, JSON.stringify(bar));
    await t.shot("set-video-04-adding");
    await page.evaluate(() => { window.__videoStub.release = true; });
    check("…gone once it's kept", await t.waitFor(() => !document.getElementById("video-progress")));
    // The bar goes with the last step, a moment before the pick answers:
    // the row is busy until then.
    await t.waitFor(() => Object.values(window.__videoStub.videos).includes(2222));
    await t.settle();
    await setStub({ pickProgress: null, pickHold: false, release: false });
    // All of it over: the trim screen opens on top, so the bar goes then,
    // not when the trimmed video is kept (it would flash as the screen closes).
    await setStub({ bytes: 2222, pickProgress: [0, 1], trimHold: true });
    await menu(0);
    await pick("Replace video");
    await modal("Choose one");
    const trimOpen = await t.waitFor(() => window.__videoStub.trimOpen === true);
    const barThen = await page.evaluate(() => !!document.getElementById("video-progress"));
    check("…and gone once it has all come over (the trim screen opens)", trimOpen && !barThen);
    await page.evaluate(() => { window.__videoStub.release = true; });
    await t.settle();
    await setStub({ trimHold: false, release: false });
    check("Replace asks how; a chosen one takes the old one's place",
        /Replace/.test(text) && (await stub()).videos[K(set1.id)] === 2222 && (await videoKeys()).length === 1, `${text} ${JSON.stringify((await stub()).videos)}`);

    // --- Filmed before the numbers ---
    await menu(1);
    await pick("Record video");
    let keys = await videoKeys();
    const draft = keys.find(k => k.includes("-draft-"));
    check("an empty row filmed: the video waits under a draft key, badged",
        !!draft && JSON.stringify(await badges()) === "[true,true,false]", JSON.stringify(keys));
    const kept = await page.evaluate(() => localStorage.getItem("fitness.setDrafts"));
    check("…kept with the row's draft", !!kept && kept.includes(draft), kept);
    await t.reloadAt("#/workouts");
    await t.startWorkout();
    await t.settle();
    check("after a reload: still on the row", JSON.stringify(await badges()) === "[true,true,false]", JSON.stringify(await badges()));
    const set2 = await logSet(1, 82.5, 5);
    keys = await videoKeys();
    check("the row saves: the video moves to its set, no draft left",
        JSON.stringify(keys) === JSON.stringify([K(set1.id), K(set2.id)].sort()) && JSON.stringify(await badges()) === "[true,true,false]", JSON.stringify(keys));
    const draftsLeft = await page.evaluate(() => localStorage.getItem("fitness.setDrafts"));
    check("…and the draft is gone", !draftsLeft || !draftsLeft.includes("draft-"), draftsLeft);

    // --- A set emptied: its video stays with the row ---
    let deleted = t.response("DELETE", /\/sets\/\d+/);
    const r2 = await row(1);
    await r2.$eval(".weight-input", i => { i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); });
    await r2.$eval(".reps-input", i => { i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); });
    await deleted;
    await t.settle();
    keys = await videoKeys();
    check("set emptied (deleted, row kept): its video back under a draft key, still badged",
        keys.includes(K(set1.id)) && !keys.includes(K(set2.id)) && keys.some(k => k.includes("-draft-")) && (await badges())[1], JSON.stringify(keys));
    const set2b = await logSet(1, 85, 3);
    keys = await videoKeys();
    check("…typed again: the new set gets it", JSON.stringify(keys) === JSON.stringify([K(set1.id), K(set2b.id)].sort()), JSON.stringify(keys));

    // --- Delete video ---
    await menu(1);
    await pick("Delete video");
    text = await modal("Cancel");
    check("Delete video asks first (Cancel keeps it)", /Delete this set's video/.test(text) && (await videoKeys()).includes(K(set2b.id)), text);
    await menu(1);
    await pick("Delete video");
    await modal("Delete video");
    check("…Delete video: gone, the badge too, the set kept",
        !(await videoKeys()).includes(K(set2b.id)) && JSON.stringify(await badges()) === "[true,false,false]"
            && (await page.$$(ROWS)).length === 3, JSON.stringify(await videoKeys()));

    // --- Delete set ---
    await menu(0);
    await pick("Delete set");
    text = await modal("Cancel");
    check("Delete set with a video asks first", /and its video/.test(text) && (await page.$$(ROWS)).length === 3, text);
    await menu(0);
    await pick("Delete set");
    deleted = t.response("DELETE", /\/sets\/\d+/);
    await modal("Delete set");
    await deleted;
    await t.waitFor(arg => { const [sel, n] = arg.split("@"); return document.querySelectorAll(sel).length === Number(n); }, ROWS + "@2");
    const sets = await t.liveSets();
    check("…Delete set: the row, the set (80x5) and its video go",
        (await page.$$(ROWS)).length === 2 && JSON.stringify(sets) === JSON.stringify(["85x3"]) && !(await videoKeys()).includes(K(set1.id)),
        JSON.stringify({ sets, keys: await videoKeys(), rows: (await page.$$(ROWS)).length }));
    await menu(0);
    deleted = t.response("DELETE", /\/sets\/\d+/);
    await pick("Delete set");
    await deleted;
    await t.waitFor(arg => { const [sel, n] = arg.split("@"); return document.querySelectorAll(sel).length === Number(n); }, ROWS + "@1");
    check("a set with no video: deleted at once, as × did", (await page.$$(ROWS)).length === 1 && !(await page.$(".modal-overlay")));

    // --- The camera refused ---
    await setStub({ camera: "denied" });
    await menu(0);
    await pick("Record video");
    text = await modal("Cancel");
    check("camera refused: the row says so and offers Settings", /Turn on Camera/.test(text), text);
    check("…nothing kept", JSON.stringify(await videoKeys()) === "[]", JSON.stringify(await videoKeys()));
});
