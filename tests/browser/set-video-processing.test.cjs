/* A set video saved from the trim screen and made in the background
   (utils/setVideo.js, components/setRowVideo.js), with the stand-in
   SetVideo plugin (healthStub.cjs, video.processing):
   - the set's badge shows at once, pulsing while it's being made; Play
     and Share say it'll be ready in a moment;
   - Settings › Set videos counts it as being made;
   - still being made after a reload;
   - done: the badge stops pulsing and it plays;
   - a row filmed before its numbers: still being made when its set saves
     (the draft key moves with it), then done under the set;
   - one that couldn't be made: the badge goes, and the app says so;
   - deleted while being made: gone, never finished. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");
const { videoKit } = require("./setVideoKit.cjs");

run({ prefix: "setvideoproc", workoutName: "Proc Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const me = await t.api("GET", "/auth/me");
    const { K, ROWS, stub, row, menu, pick, modal, logSetInRow } = videoKit(t, me);
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    await t.finishedSession(workout.id, [
        [bench, { weight: 80, reps: 5 }], [bench, { weight: 80, reps: 5 }], [bench, { weight: 80, reps: 5 }]
    ]);
    const badge = n => page.$$eval(ROWS, (rs, n) => {
        const c = rs[n].querySelector(".set-input-num").classList;
        return c.contains("video-processing") ? "making" : c.contains("has-video") ? "video" : "none";
    }, n);
    const finish = (key, ok) => page.evaluate((k, o) => window.__videoStubFinish(k, o), key, ok);
    async function storageSummary() {
        return page.evaluate(async () => {
            const V = await import(new URL("src/utils/setVideo.js", location.href).href);
            const S = await import(new URL("src/views/setVideos.js", location.href).href);
            return S.setVideosSummary(await V.setVideoStorage());
        });
    }

    await installHealthStub(page, { video: { processing: true, bytes: 3000 } });
    await t.reloadAt("#/workouts");
    await t.startWorkout();
    await t.settle();

    // --- Saved: being made ---
    const set1 = await logSetInRow(0, 80, 5);
    await menu(0);
    await pick("Record video");
    check("saved from the trim screen: badged at once, pulsing while it's made",
        (await badge(0)) === "making" && (K(set1.id) in (await stub()).making), await badge(0));
    let items = await menu(0);
    check("…its ⋮ already has the video's items", items.includes("Play video"), JSON.stringify(items));
    await pick("Play video");
    let text = await modal("OK");
    check("…Play: it'll be ready in a moment, nothing played",
        /still being made/.test(text) && !((await stub()).played || []).length, text);
    await menu(0);
    await pick("Share video");
    text = await modal("OK");
    check("…Share: the same", /still being made/.test(text) && !((await stub()).sharedKeys || []).length, text);
    check("Settings › Set videos: one being made", (await storageSummary()) === "1 video · 1 being made", await storageSummary());

    await t.reloadAt("#/workouts");
    await t.startWorkout();
    await t.settle();
    check("after a reload: still being made", (await badge(0)) === "making", await badge(0));

    // --- Done ---
    await finish(K(set1.id), true);
    await t.waitFor(() => !document.querySelector(".set-input-num.video-processing"));
    check("done: the badge stops pulsing", (await badge(0)) === "video", await badge(0));
    await menu(0);
    await pick("Play video");
    check("…and it plays", JSON.stringify((await stub()).played) === JSON.stringify([K(set1.id)]), JSON.stringify((await stub()).played));
    const summary = await storageSummary();
    check("Settings: its size now, nothing being made", /^1 video · \d/.test(summary) && !/being made/.test(summary), summary);

    // --- Filmed before the numbers, its set saving while it's made ---
    await menu(1);
    await pick("Record video");
    const draft = Object.keys((await stub()).making).find(k => k.includes("-draft-"));
    check("an empty row filmed: made under a draft key", !!draft && (await badge(1)) === "making", JSON.stringify((await stub()).making));
    const set2 = await logSetInRow(1, 82.5, 5);
    let making = Object.keys((await stub()).making);
    check("…its set saves: what's being made moves to the set",
        JSON.stringify(making) === JSON.stringify([K(set2.id)]) && (await badge(1)) === "making", JSON.stringify(making));
    await finish(K(set2.id), true);
    await t.waitFor(() => !document.querySelector(".set-input-num.video-processing"));
    check("…done under the set", (await badge(1)) === "video" && (K(set2.id) in (await stub()).videos), await badge(1));

    // --- Couldn't be made ---
    const set3 = await logSetInRow(2, 85, 3);
    await menu(2);
    await pick("Record video");
    check("a third being made", (await badge(2)) === "making");
    await finish(K(set3.id), false);
    await page.waitForSelector(".modal-overlay");
    text = await modal("OK");
    check("couldn't be made: the app says so", /couldn't be finished/.test(text) && /Record or choose it again/.test(text), text);
    check("…and the badge goes", (await badge(2)) === "none", await badge(2));

    // --- Deleted while being made ---
    await menu(2);
    await pick("Record video");
    await menu(2);
    await pick("Delete video");
    await modal("Delete video");
    check("deleted while being made: gone from the phone's list too",
        (await badge(2)) === "none" && !(K(set3.id) in (await stub()).making), JSON.stringify((await stub()).making));
});
