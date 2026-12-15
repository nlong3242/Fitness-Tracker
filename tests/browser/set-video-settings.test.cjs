/* Set videos in Settings (views/setVideos.js, views/permissions.js), with
   the stand-in SetVideo plugin (healthStub.cjs, video):
   - Settings › Workouts has a Set videos row in the app only, saying how
     many of this account's videos and their size (another account's
     never counted); its page says the same, keeps its place on a reload,
     and Delete all (asked first) deletes only this account's;
   - Permissions has Camera & microphone: Allow asks both of Apple's
     questions, On with both, Off (to iPhone Settings) if either was
     refused; the first start's intro lists it and Allow all asks it. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");
const { videoKit } = require("./setVideoKit.cjs");

run({ prefix: "setvideoset", workoutName: "Settings Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const me = await t.api("GET", "/auth/me");
    const { K } = videoKit(t, me);
    const OTHER = `a${me.id + 1000}-5`;
    const videos = () => page.evaluate(() => Object.keys((window.__videoStub && window.__videoStub.videos) || {}).sort());
    const calls = () => page.evaluate(() => (window.__healthCalls || []).filter(c => c.plugin === "SetVideo").map(c => c.method));
    const text = sel => page.$eval(sel, e => e.textContent.trim());
    // The tidy-up ran today already: these made-up set ids aren't sets on the server.
    const tidied = () => page.evaluate(() => {
        const d = new Date();
        localStorage.setItem("fitness.videoTidiedOn",
            `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    });
    async function reloadAt(hash) {
        await page.evaluate(h => { location.hash = h; }, hash);
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await t.settle();
    }
    const permRows = sel => page.$$eval(`${sel} .perm-row`, rs => rs.map(r =>
        r.dataset.key + ":" + (r.querySelector(".perm-state.on") ? "on" : r.matches("[data-ask]") ? "allow" : "settings")));

    // --- A browser: no row ---
    await reloadAt("#/settings");
    await page.waitForSelector("#settings-rest-btn");
    check("browser: no Set videos row", !(await page.$("#settings-videos-btn")));

    // --- The app: the Settings row ---
    await installHealthStub(page, { asked: true, video: {
        camera: "prompt", microphone: "prompt",
        videos: { [K(1)]: 150e6, [K(2)]: 1050e6, [OTHER]: 5e9 } } });
    await tidied();
    await reloadAt("#/settings");
    await t.waitFor(() => { const s = document.getElementById("settings-videos-btn-sub"); return s && s.textContent !== "…"; });
    check("Settings: a Set videos row, this account's 2 videos and their size (not the other's 5 GB)",
        (await text("#settings-videos-btn-sub")) === "2 videos · 1.2 GB", await text("#settings-videos-btn-sub"));
    check("…Permissions mentions the camera", /camera/.test(await text("#settings-perm-btn-sub")), await text("#settings-perm-btn-sub"));
    await t.shot("set-video-settings-01-row");

    // --- Its page ---
    await page.click("#settings-videos-btn");
    await page.waitForSelector("#videos-storage-sub");
    await t.waitFor(() => document.getElementById("videos-storage-sub").textContent !== "…");
    check("the page: its route, the same figures, a red Delete all",
        (await page.evaluate(() => location.hash)) === "#/settings/videos" && (await text("#videos-storage-sub")) === "2 videos · 1.2 GB"
            && await page.$eval("#videos-delete-card", c => !c.hidden) && await page.$eval("#videos-delete-btn", b => b.classList.contains("danger")),
        await text("#videos-storage-sub"));
    check("…says they're on this phone only, gone with the app unless saved to Photos",
        /this phone only/.test(await text(".settings-hint")) && /delete the app/.test(await text(".settings-hint")) && /Photos/.test(await text(".settings-hint")));
    await t.shot("set-video-settings-02-page");
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#videos-storage-sub");
    check("…a reload stays on it", (await page.evaluate(() => location.hash)) === "#/settings/videos");
    await t.waitFor(() => document.getElementById("videos-storage-sub").textContent !== "…");

    await page.click("#videos-delete-btn");
    let msg = await t.confirmText();
    check("Delete all asks first (this phone's), saying Photos copies stay", msg === "Delete all 2 of your set videos from this phone? Any you saved to Photos stay there.", msg);
    await page.click(".modal-cancel");
    await t.settle();
    check("…Cancel keeps them", (await videos()).length === 3);
    await page.click("#videos-delete-btn");
    await t.confirmText();
    await page.click(".modal-confirm");
    await t.waitFor(() => document.getElementById("videos-storage-sub").textContent === "None yet");
    check("…Delete all: this account's gone, another account's kept; None yet, no Delete all",
        JSON.stringify(await videos()) === JSON.stringify([OTHER]) && (await text("#videos-storage-sub")) === "None yet"
            && await page.$eval("#videos-delete-card", c => c.hidden), JSON.stringify(await videos()));
    await page.click("#videos-back-btn");
    await page.waitForSelector("#settings-videos-btn");
    await t.waitFor(() => document.getElementById("settings-videos-btn-sub").textContent === "None yet");
    check("Back: Settings says None yet", (await text("#settings-videos-btn-sub")) === "None yet");

    // --- Permissions: Camera & microphone ---
    await reloadAt("#/settings/permissions");
    await page.waitForSelector("#perm-list .perm-row");
    let rows = await permRows("#perm-list");
    check("Permissions: Camera & microphone, not asked: Allow", rows.includes("camera:allow"), rows.join(","));
    await page.click('#perm-list [data-key="camera"]');
    await t.waitFor(() => !!document.querySelector('#perm-list [data-key="camera"] .perm-state.on'));
    rows = await permRows("#perm-list");
    check("…Allow: both of Apple's questions, then On", (await calls()).includes("askAccess") && rows.includes("camera:on"), rows.join(","));
    await page.evaluate(() => { window.__videoStub.microphone = "denied"; sessionStorage.setItem("__healthStub",
        JSON.stringify({ ...JSON.parse(sessionStorage.getItem("__healthStub")), video: window.__videoStub })); });
    await reloadAt("#/settings/permissions");
    await page.waitForSelector('#perm-list [data-key="camera"]');
    rows = await permRows("#perm-list");
    const sub = await text('#perm-list [data-key="camera"] .settings-row-sub');
    check("…the microphone refused: Off, pointing to iPhone Settings", rows.includes("camera:settings") && /iPhone Settings/.test(sub), `${rows.join(",")} ${sub}`);
    await t.shot("set-video-settings-03-permissions");

    // --- Permissions: Photos ---
    await page.evaluate(() => { window.__videoStub.microphone = "granted"; window.__videoStub.photos = "prompt"; sessionStorage.setItem("__healthStub",
        JSON.stringify({ ...JSON.parse(sessionStorage.getItem("__healthStub")), video: window.__videoStub })); });
    await reloadAt("#/settings/permissions");
    await page.waitForSelector('#perm-list [data-key="photos"]');
    rows = await permRows("#perm-list");
    check("Permissions: Photos, not asked: Allow", rows.includes("photos:allow"), rows.join(","));
    await page.click('#perm-list [data-key="photos"]');
    await t.waitFor(() => !!document.querySelector('#perm-list [data-key="photos"] .perm-state.on'));
    check("…Allow: Apple's Photos question, then On", (await calls()).includes("askPhotos"));
    await page.evaluate(() => { window.__videoStub.photos = "denied"; sessionStorage.setItem("__healthStub",
        JSON.stringify({ ...JSON.parse(sessionStorage.getItem("__healthStub")), video: window.__videoStub })); });
    await reloadAt("#/settings/permissions");
    await page.waitForSelector('#perm-list [data-key="photos"]');
    rows = await permRows("#perm-list");
    check("…refused: Off, pointing to iPhone Settings", rows.includes("photos:settings"), rows.join(","));

    // --- The first start's intro ---
    await installHealthStub(page, { asked: true, permissionsIntro: true, video: { camera: "prompt", microphone: "prompt", photos: "prompt" } });
    await reloadAt("#/home");
    await page.waitForSelector("#permissions-screen .perm-row");
    await t.settle();
    rows = await permRows("#permissions-screen");
    check("first start: the intro lists Camera & microphone and Photos to allow", rows.includes("camera:allow") && rows.includes("photos:allow"), rows.join(","));
    await page.click("#perm-allow-all");
    await t.waitFor(() => !document.getElementById("permissions-screen"));
    const v = await page.evaluate(() => ({ camera: window.__videoStub.camera, microphone: window.__videoStub.microphone, photos: window.__videoStub.photos }));
    check("…Allow all asks them too", (await calls()).includes("askAccess") && (await calls()).includes("askPhotos")
        && v.camera === "granted" && v.microphone === "granted" && v.photos === "granted", JSON.stringify(v));
});
