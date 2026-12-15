/* Last time's videos on the live workout (utils/lastVideos.js), with the
   stand-in SetVideo plugin (healthStub.cjs, video):
   - each row gets the newest video filmed at its place: set 1 last time's,
     set 2 the time before's (last time's set 2 wasn't filmed);
   - while the row has none of its own: a faint badge, and "Play last
     video (date)" first in its ⋮, which plays that one;
   - filmed now: the row's own badge, its own video under its own key, and
     last time's still in the ⋮ after Play video;
   - a set never filmed anywhere: no badge, no item;
   - last time's video only backed up (another phone's): Play last video
     downloads it first, with a bar that goes once done, then plays it. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");

run({ prefix: "setvideolast", workoutName: "Video Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const me = await t.api("GET", "/auth/me");
    const K = id => `a${me.id}-${id}`;
    const ROWS = ".exercise-card.active .set-input-row";

    // A finished time of the workout with this many sets; their ids.
    async function doneBefore(count) {
        const session = await t.api("POST", `/workouts/${workout.id}/sessions`, {});
        const ids = [];
        for (let i = 0; i < count; i++) {
            ids.push((await t.api("POST", `/sessions/${session.id}/sets?exerciseId=${bench.id}`, { weight: 80, reps: 5 })).id);
        }
        await t.api("POST", `/sessions/${session.id}/finish`, {});
        return ids;
    }
    // The time before: three sets, 1 and 2 filmed. Last time: three, only 1 filmed.
    const before = await doneBefore(3);
    const last = await doneBefore(3);

    const stub = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__videoStub || {})));
    const badges = () => page.$$eval(ROWS, rs => rs.map(r => {
        const n = r.querySelector(".set-input-num");
        return n.classList.contains("has-video") ? "own" : n.classList.contains("last-video") ? "last" : "-";
    }));
    async function menu(n) {
        await (await page.$$(ROWS))[n].$eval(".set-input-more", b => b.click());
        await page.waitForSelector(".action-menu");
        return page.$$eval(".action-menu-item", items => items.map(i => i.textContent));
    }
    async function pick(label) {
        await page.$$eval(".action-menu-item", (items, label) => items.find(i => i.textContent === label).click(), label);
        await t.settle();
    }

    await installHealthStub(page, { video: { videos: { [K(before[0])]: 1000, [K(before[1])]: 1000, [K(last[0])]: 1000 } } });
    await t.reloadAt("#/workouts");
    await t.startWorkout();
    await t.settle();
    const shown = await t.waitFor(() => document.querySelectorAll(".exercise-card.active .set-input-num.last-video").length === 2);
    check("set 1 and 2 have a last video, set 3 none: faint badges", shown && JSON.stringify(await badges()) === '["last","last","-"]',
        JSON.stringify(await badges()));
    await t.shot("set-video-last-01-badges");

    const n = new Date();
    const day = n.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    const playLast = `Play last video (${day})`;
    let labels = await menu(0);
    check("⋮: Play last video (date) first, then Record, Choose, Delete set",
        JSON.stringify(labels) === JSON.stringify([playLast, "Record video", "Choose video", "Delete set"]), JSON.stringify(labels));
    await t.shot("set-video-last-02-menu");
    await pick(playLast);
    check("set 1 plays last time's set 1", JSON.stringify((await stub()).played) === JSON.stringify([K(last[0])]), JSON.stringify((await stub()).played));

    await menu(1);
    await pick(playLast);
    check("set 2 plays the newest set 2 filmed: the time before's (last time's wasn't)",
        JSON.stringify((await stub()).played.slice(-1)) === JSON.stringify([K(before[1])]), JSON.stringify((await stub()).played));

    labels = await menu(2);
    check("set 3, never filmed: no Play last video", !labels.some(l => l.startsWith("Play last video")), JSON.stringify(labels));
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector(".action-menu-item"));
    await t.settle();

    // Filmed now: its own video, last time's untouched.
    await menu(0);
    await pick("Record video");
    const keys = Object.keys((await stub()).videos);
    check("filmed now: its own video under a new key, last time's kept",
        keys.length === 4 && [K(before[0]), K(before[1]), K(last[0])].every(k => keys.includes(k)), JSON.stringify(keys));
    check("…its own badge takes the faint one's place", JSON.stringify(await badges()) === '["own","last","-"]', JSON.stringify(await badges()));
    labels = await menu(0);
    check("…⋮: Play video, then Play last video", labels[0] === "Play video" && labels[1] === playLast, JSON.stringify(labels));
    await t.shot("set-video-last-03-own");

    // Last time's set 3 filmed on another phone: only backed up.
    const calls = [];
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" };
    t.setOnRequest(function(req, url) {
        const path = new URL(url).pathname;
        if (path !== "/set-videos" && !/^\/sets\/\d+\/video\//.test(path)) return false;
        const reply = body => { req.respond({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(body) }); return true; };
        if (req.method() === "OPTIONS") { req.respond({ status: 204, headers: cors }); return true; }
        calls.push(`${req.method()} ${path}`);
        if (path === "/set-videos") {
            return reply({ videos: [{ setId: last[2], bytes: 3000, durationSeconds: 30, uploadedAt: "2026-12-07T10:00:00Z" }],
                totalBytes: 3000, capBytes: 3e9, available: true });
        }
        if (path === `/sets/${last[2]}/video/download-url`) {
            return reply({ url: `https://r2.test/get/${last[2]}`, expiresAt: "2026-12-07T10:20:00Z", bytes: 3000 });
        }
        return false;
    });
    await t.reloadAt(new URL(page.url()).hash);
    await t.waitFor(() => document.querySelectorAll(".exercise-card.active .set-input-num.last-video").length >= 2);
    await t.settle();
    labels = await menu(2);
    check("set 3: last time's backed-up video in the ⋮", labels[0] === playLast, JSON.stringify(labels));
    await pick(playLast);
    await t.waitFor(k => ((window.__videoStub || {}).played || []).includes(k), K(last[2]));
    await t.settle();
    check("…Play last video: downloaded (its link asked once), played, no bar left",
        calls.filter(c => c === `GET /sets/${last[2]}/video/download-url`).length === 1
            && ((await stub()).played || []).includes(K(last[2])) && !(await page.$("#video-progress")),
        JSON.stringify([calls, (await stub()).played]));
});
