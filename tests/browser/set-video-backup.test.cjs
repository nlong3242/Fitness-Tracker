/* Set video backup (utils/setVideoBackup.js), with the stand-in SetVideo
   plugin (healthStub.cjs, video) and the server's backup calls answered
   here (the test backend has no R2), as SetVideoService does:
   - a set backed up from another phone only: a hollow badge; Play
     downloads it (from its download link) first, then plays;
   - the first video saved asks once (Back up / Not now); Back up backs
     up what's waiting: a small one goes up as it is (Wi-Fi only), a big
     raw one is made smaller first, one over 2:00 stays on the phone, one
     downloaded from the backup isn't sent back;
   - an upload done is completed with the server; one whose link ran out
     (403) gets a new link;
   - Settings › Set videos: the switches and what's backed up;
   - a video replaced on another phone: this phone's old copy goes;
   - Delete video deletes the backed-up copy too;
   - a server without backup: no question, no backup card. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");

run({ prefix: "setvideobackup", workoutName: "Backup Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const [bench] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const me = await t.api("GET", "/auth/me");
    const K = n => `a${me.id}-${n}`;
    const s = await t.finishedSession(workout.id, [1, 2, 3, 4, 5].map(i => [bench, { weight: 80 + i, reps: 5 }]));
    const [s1, s2, s3, s4, s5] = (await t.api("GET", `/sessions/${s.id}/sets`)).map(x => x.id);
    const summaryHash = `#/workouts/${workout.id}/sessions/${s.id}?date=${s.date}`;
    const ROW = id => `.summary-set-num[data-set-id="${id}"]`;
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const stub = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__videoStub || {})));
    const nativeCalls = method => page.evaluate(m => (window.__healthCalls || [])
        .filter(c => c.plugin === "SetVideo" && c.method === m).map(c => c.options), method);
    const classes = id => page.$eval(ROW(id), e => ({ video: e.classList.contains("has-video"), remote: e.classList.contains("video-remote") }));

    // --- The server's backup calls ---
    const server = { available: true, videos: new Map([[s4, 3000]]), pending: new Map(), nextId: 1, calls: [] };
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" };
    t.setOnRequest(function(req, url) {
        const path = new URL(url).pathname;
        if (path !== "/set-videos" && !/^\/sets\/\d+\/video(\/|$)/.test(path)) return false;
        const reply = (status, body) => {
            req.respond({ status, headers: cors, contentType: "application/json", body: body === undefined ? "" : JSON.stringify(body) });
            return true;
        };
        if (req.method() === "OPTIONS") return reply(204);
        server.calls.push(`${req.method()} ${path}`);
        const setId = Number((path.match(/^\/sets\/(\d+)/) || [])[1]);
        const body = req.postData() ? JSON.parse(req.postData()) : {};
        if (path === "/set-videos") {
            const videos = [...server.videos].map(([id, bytes]) => ({ setId: id, bytes, durationSeconds: 30, uploadedAt: "2026-12-07T10:00:00Z" }));
            return reply(200, { videos, totalBytes: videos.reduce((n, v) => n + v.bytes, 0), capBytes: 3e9, available: server.available });
        }
        if (path.endsWith("/upload-url")) {
            const uploadId = server.nextId++;
            server.pending.set(uploadId, { setId, bytes: body.bytes, seconds: body.durationSeconds });
            return reply(200, { uploadId, url: `https://r2.test/put/${uploadId}`, expiresAt: "2026-12-07T16:00:00Z" });
        }
        if (path.endsWith("/complete")) {
            const up = server.pending.get(body.uploadId);
            if (!up || up.setId !== setId) return reply(404, {});
            server.pending.delete(body.uploadId);
            server.videos.set(setId, up.bytes);
            return reply(200, { setId, bytes: up.bytes, durationSeconds: up.seconds, uploadedAt: "2026-12-07T10:05:00Z" });
        }
        if (path.endsWith("/download-url")) {
            return server.videos.has(setId) ? reply(200, { url: `https://r2.test/get/${setId}`, expiresAt: "2026-12-07T10:20:00Z", bytes: server.videos.get(setId) }) : reply(404, {});
        }
        if (req.method() === "DELETE") {
            server.videos.delete(setId);
            return reply(200, {});
        }
        return false;
    });
    const called = call => server.calls.filter(c => c === call).length;
    async function until(what, fn) {
        for (let i = 0; i < 200; i++) {
            if (await fn()) return true;
            await new Promise(r => setTimeout(r, 50));
        }
        check(`(timed out waiting: ${what})`, false);
        return false;
    }
    const openSummary = async () => {
        await t.reloadAt(summaryHash);
        await page.waitForSelector(ROW(s1));
        await t.settle();
    };
    async function menu(id) {
        await (await page.$(`${ROW(id)} ~ .summary-set-more`)).click();
        await page.waitForSelector(".action-menu-item");
        return t.menuLabels();
    }
    async function choose(label) {
        await page.$$eval(".action-menu-item", (items, label) => items.find(i => i.textContent === label).click(), label);
    }

    // On the phone: set 1 small (an ordinary set video), set 2 a big raw
    // recording, set 3 over 2:00. Set 4 is backed up from another phone.
    await installHealthStub(page, { asked: true, video: {
        videos: { [K(s1)]: 2000000, [K(s2)]: 60000000, [K(s3)]: 5000000 },
        seconds: { [K(s3)]: 150 },
        downloadBytes: 3000 } });
    await openSummary();
    await t.waitFor(sel => !!document.querySelector(sel), ROW(s4) + ".video-remote");

    // --- Off: another phone's video shows, nothing goes up ---
    check("set 4, backed up from another phone: a hollow badge; set 1 (here) a full one",
        eq(await classes(s4), { video: true, remote: true }) && eq(await classes(s1), { video: true, remote: false }),
        JSON.stringify([await classes(s4), await classes(s1)]));
    const hollow = await page.$eval(`${ROW(s4)} span`, e => getComputedStyle(e, "::after").backgroundColor);
    const full = await page.$eval(`${ROW(s1)} span`, e => getComputedStyle(e, "::after").backgroundColor);
    check("…hollow: not the pink disc", hollow !== full, `${hollow} vs ${full}`);
    await t.shot("set-video-backup-01-remote");
    check("backup off: nothing uploaded, nothing asked of the server but the list",
        (await nativeCalls("upload")).length === 0 && !server.calls.some(c => c.includes("upload-url")), JSON.stringify(server.calls));

    let labels = await menu(s4);
    check("⋮ on set 4: as for a video on this phone", eq(labels, ["Play video", "Share video", "Replace video", "Delete video", "Delete set"]), JSON.stringify(labels));
    await choose("Play video");
    await until("set 4 played", async () => ((await stub()).played || []).includes(K(s4)));
    check("…Play: its download link asked for, downloaded, then played",
        called(`GET /sets/${s4}/video/download-url`) === 1 && (await stub()).videos[K(s4)] === 3000
            && eq((await nativeCalls("download")).map(o => o.url), [`https://r2.test/get/${s4}`]),
        JSON.stringify(server.calls));
    await t.settle();
    check("…now on this phone: the full badge, no download bar left",
        eq(await classes(s4), { video: true, remote: false }) && !(await page.$("#video-progress")), JSON.stringify(await classes(s4)));

    // --- The first video saved asks; Back up ---
    await menu(s5);
    await choose("Record video");
    await page.waitForSelector(".modal-confirm");
    const question = await page.$eval(".modal-message", e => e.textContent);
    const buttons = await page.$$eval(".modal-overlay button", bs => bs.map(b => b.textContent));
    check("a video saved: asked once, Back up / Not now",
        /^Back up your set videos/.test(question) && eq(buttons, ["Not now", "Back up"]), `${question} ${JSON.stringify(buttons)}`);
    await t.shot("set-video-backup-02-question");
    await page.click(".modal-confirm");
    await until("uploads started", async () => (await nativeCalls("upload")).length >= 2 && (await nativeCalls("reprocess")).length >= 1);
    await t.settle();
    let uploads = await nativeCalls("upload");
    check("Back up: set 1 and the new set 5 go up, Wi-Fi only, to their links",
        eq(uploads.map(u => u.key).sort(), [K(s1), K(s5)].sort()) && uploads.every(u => u.wifiOnly === true && /^https:\/\/r2\.test\/put\/\d+$/.test(u.url)),
        JSON.stringify(uploads));
    check("…the big raw one (set 2) is made smaller first; over 2:00 (set 3) and the downloaded one (set 4) stay",
        eq((await nativeCalls("reprocess")).map(o => o.key), [K(s2)]) && !server.calls.some(c => c.includes(`/sets/${s3}/`) || c === `POST /sets/${s4}/video/upload-url`),
        JSON.stringify(server.calls));
    check("…upload links asked with each video's size and length",
        eq([...server.pending.values()].map(p => [p.setId, p.bytes, p.seconds]).sort((a, b) => a[0] - b[0]), [[s1, 2000000, 30], [s5, 1000, 30]]),
        JSON.stringify([...server.pending.values()]));

    // --- Uploads done ---
    await page.evaluate(k => window.__videoStubUploaded(k, true), K(s1));
    await until("set 1 completed", () => server.videos.get(s1) === 2000000);
    check("set 1 uploaded: the server told (complete)", called(`POST /sets/${s1}/video/complete`) === 1, JSON.stringify(server.calls));

    await page.evaluate(k => window.__videoStubFinish(k, true), K(s2));
    await until("set 2 up after processing", async () => (await nativeCalls("upload")).some(u => u.key === K(s2)));
    check("set 2 made smaller: then it goes up as it is now",
        [...server.pending.values()].some(p => p.setId === s2 && p.bytes === 15000000), JSON.stringify([...server.pending.values()]));

    await page.evaluate(k => window.__videoStubUploaded(k, false, 403), K(s5));
    await until("set 5 asked again", async () => (await nativeCalls("upload")).filter(u => u.key === K(s5)).length === 2);
    check("set 5's link ran out (403): a new link, uploading again",
        called(`POST /sets/${s5}/video/upload-url`) === 2, JSON.stringify(server.calls));

    // --- Settings ---
    await t.reloadAt("#/settings/videos");
    await page.waitForSelector("#videos-backup-card:not([hidden])");
    await t.waitFor(() => document.getElementById("videos-backup-sub").textContent !== "");
    const sub = await page.$eval("#videos-backup-sub", e => e.textContent);
    check("Settings: backup on, Wi-Fi only on, what's backed up, 2 uploading, set 3 stays here",
        await page.$eval("#videos-backup-switch", b => b.getAttribute("aria-checked")) === "true"
            && await page.$eval("#videos-wifi-switch", b => b.getAttribute("aria-checked")) === "true"
            && /^2 videos · .+ of 3 GB · 2 uploading · 1 over 2:00 stays on this phone$/.test(sub)
            && /other phones can download/.test(await page.$eval("#videos-hint", e => e.textContent)),
        sub);
    await t.shot("set-video-backup-03-settings");
    await page.click("#videos-wifi-switch");
    const wifi = await page.evaluate(id => JSON.parse(localStorage.getItem("fitness.videoBackup"))[id].wifiOnly, String(me.id));
    check("…Wi-Fi only off: kept", wifi === false && await page.$eval("#videos-wifi-switch", b => b.getAttribute("aria-checked")) === "false");

    // --- Replaced on another phone ---
    server.videos.set(s1, 7777);
    await openSummary();
    await until("the old copy gone", async () => !((await stub()).videos || {})[K(s1)]);
    await t.waitFor(sel => !!document.querySelector(sel), ROW(s1) + ".video-remote");
    check("set 1 replaced on another phone: the old copy here goes, it shows as backed up",
        eq(await classes(s1), { video: true, remote: true }) && called(`POST /sets/${s1}/video/upload-url`) === 1,
        JSON.stringify(await classes(s1)));

    // --- History: a tap on a backed-up-only set downloads it, then plays ---
    const CHIP = `.exh-set[data-set-id="${s1}"]`;
    await t.reloadAt(`#/exercises/${bench.id}/history`);
    await t.waitFor(sel => !!document.querySelector(sel), CHIP + ".video-remote");
    await page.click(CHIP);
    await until("set 1 played from History", async () => ((await stub()).played || []).includes(K(s1)));
    await t.settle();
    check("History: set 1's chip downloads it (its link asked once), plays it, no bar left, the full badge",
        called(`GET /sets/${s1}/video/download-url`) === 1 && !!((await stub()).videos || {})[K(s1)]
            && !(await page.$("#video-progress")) && !(await page.$(CHIP + ".video-remote")),
        JSON.stringify(server.calls));

    // --- Delete video ---
    await openSummary();
    await menu(s4);
    await choose("Delete video");
    await page.waitForSelector(".modal-confirm");
    const ask = await page.$eval(".modal-message", e => e.textContent);
    await page.click(".modal-confirm");
    await until("set 4's backup deleted", () => called(`DELETE /sets/${s4}/video`) === 1);
    await t.settle();
    check("Delete video: asked (saying the backup goes too), gone here and backed up",
        /backup too/.test(ask) && !((await stub()).videos || {})[K(s4)] && !server.videos.has(s4) && eq(await classes(s4), { video: false, remote: false }),
        ask);

    // --- A server without backup ---
    server.available = false;
    await page.evaluate(() => localStorage.removeItem("fitness.videoBackup"));
    await t.reloadAt("#/settings/videos");
    await t.waitFor(() => document.getElementById("videos-storage-sub").textContent !== "…");
    await t.settle();
    check("no backup on the server: no backup card, the phone-only note",
        await page.$eval("#videos-backup-card", c => c.hidden) && /never uploaded/.test(await page.$eval("#videos-hint", e => e.textContent)));
    await openSummary();
    await menu(s5);
    await choose("Replace video");
    await page.waitForSelector(".modal-overlay");
    await page.$$eval(".modal-overlay button", bs => bs.find(b => b.textContent === "Record a new one").click());
    await t.settle();
    check("…a video saved: nothing asked", !(await page.$(".modal-overlay")));
});
