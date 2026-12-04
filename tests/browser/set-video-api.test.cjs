/* utils/setVideo.js, run in the page against the stand-in SetVideo plugin
   (healthStub.cjs, video): in a browser nothing is called and there are no
   videos; a build without the plugin fails softly; with it, record / pick
   keep the video under the set's id and hasSetVideo knows at once,
   cancelled / refused / failed answers, a draft row's video moving to its
   set, play, share, delete, the storage figures, the permissions and a
   reload. No page uses it yet (set rows come next), so this calls the
   module directly. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");

run({ prefix: "setvideoapi", workoutName: "Set Video API", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    await t.openHome();
    // fn(V, ...args) in the page, V = the module (the same one the app gets).
    const V = (fn, ...args) => page.evaluate(async (src, args) => {
        const mod = await import(new URL("src/utils/setVideo.js", location.href).href);
        return new Function("V", "args", "return (" + src + ")(V, ...args)")(mod, args);
    }, fn.toString(), args);
    const stub = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__videoStub)));
    const setStub = patch => page.evaluate(p => Object.assign(window.__videoStub, p), patch);
    const calls = () => page.evaluate(() => (window.__healthCalls || []).filter(c => c.plugin === "SetVideo").map(c => c.method));
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    // --- A browser: no plugin ---
    let r = await V(async V => ({
        available: V.setVideosAvailable(),
        record: await V.recordSetVideo({ id: 1 }),
        pick: await V.chooseSetVideo(1),
        play: await V.playSetVideo(1),
        share: await V.shareSetVideo(1),
        has: V.hasSetVideo(1),
        storage: await V.setVideoStorage(),
        keys: await V.allSetVideoKeys(),
        perms: await V.videoPermissions(),
        capacitor: !!window.Capacitor
    }));
    check("browser: not available, every call answers 'no video' without a plugin",
        eq(r, { available: false, record: { saved: false, reason: "unavailable" }, pick: { saved: false, reason: "unavailable" },
            play: false, share: false, has: false, storage: { count: 0, totalBytes: 0 }, keys: [], perms: null, capacitor: false }),
        JSON.stringify(r));

    // --- An app build without the plugin ---
    await installHealthStub(page, {});
    r = await V(async V => ({
        available: V.setVideosAvailable(),
        record: await V.recordSetVideo(5),
        play: await V.playSetVideo(5),
        loaded: [...await V.loadSetVideos()],
        storage: await V.setVideoStorage(),
        perms: await V.videoPermissions()
    }));
    check("build without the plugin: soft failures, nothing thrown",
        eq(r, { available: true, record: { saved: false, reason: "failed" }, play: false, loaded: [], storage: { count: 0, totalBytes: 0 }, perms: null }),
        JSON.stringify(r));

    // --- With the plugin ---
    await installHealthStub(page, { video: { videos: { "41": 5000 }, microphone: "prompt" } });
    r = await V(async V => {
        await V.loadSetVideos(true);
        return [V.hasSetVideo(41), V.hasSetVideo({ id: 41 }), V.hasSetVideo("41"), V.hasSetVideo(42)];
    });
    check("loadSetVideos: the phone's videos, by set id, number or set", eq(r, [true, true, true, false]), JSON.stringify(r));

    r = await V(async V => [await V.recordSetVideo({ id: 42 }), V.hasSetVideo(42)]);
    check("record: saved under the set's id, known at once", eq(r, [{ saved: true }, true]) && (await stub()).videos["42"] === 1000, JSON.stringify(r));

    await setStub({ record: "cancelled" });
    r = await V(async V => [await V.recordSetVideo(43), V.hasSetVideo(43)]);
    check("record cancelled: not saved, no video", eq(r, [{ saved: false, reason: "cancelled" }, false]), JSON.stringify(r));
    await setStub({ record: "saved", camera: "denied" });
    r = await V(V => V.recordSetVideo(43));
    check("camera refused: reason 'denied' (the page can offer Settings)", eq(r, { saved: false, reason: "denied" }), JSON.stringify(r));
    await setStub({ camera: "granted", pick: "failed" });
    r = await V(V => V.chooseSetVideo(43));
    check("pick failed: reason 'failed'", eq(r, { saved: false, reason: "failed" }), JSON.stringify(r));
    await setStub({ pick: "saved", bytes: 2500 });
    r = await V(async V => [await V.chooseSetVideo(43), V.hasSetVideo(43)]);
    check("pick: saved under the set's id", eq(r, [{ saved: true }, true]) && (await stub()).videos["43"] === 2500, JSON.stringify(r));

    r = await V(V => V.recordSetVideo("../43"));
    check("a key the plugin refuses: 'failed', nothing kept", eq(r, { saved: false, reason: "failed" }) && !("../43" in (await stub()).videos), JSON.stringify(r));

    // --- A draft row's video ---
    r = await V(async V => {
        const a = V.draftVideoKey(), b = V.draftVideoKey();
        return { a, distinct: a !== b, ok: /^draft-[A-Za-z0-9]+$/.test(a) };
    });
    check("draftVideoKey: 'draft-' + letters and digits, a new one each time", r.distinct && r.ok, JSON.stringify(r));
    r = await V(async V => {
        const draft = V.draftVideoKey();
        const recorded = await V.recordSetVideo(draft);
        const before = V.hasSetVideo(draft);
        const attached = await V.attachDraftVideo(draft, { id: 99 });
        return { recorded, before, attached, set: V.hasSetVideo(99), draftLeft: V.hasSetVideo(draft), draft };
    });
    let s = await stub();
    check("draft: filmed before the set saved, then moved to the set's id",
        r.recorded.saved && r.before && r.attached && r.set && !r.draftLeft && "99" in s.videos && !(r.draft in s.videos), JSON.stringify(r));
    const before = (await calls()).length;
    r = await V(V => V.attachDraftVideo("draft-none", { id: 98 }));
    check("…a draft with no video: nothing to move, the phone isn't asked", r === false && (await calls()).length === before, String(r));

    // --- Play, share ---
    r = await V(async V => [await V.playSetVideo({ id: 41 }), await V.playSetVideo(404)]);
    check("play: the set's video full screen; a set with none: false", eq(r, [true, false]) && eq((await stub()).played, ["41"]), JSON.stringify(r));
    r = await V(V => V.shareSetVideo(41));
    check("share: completed", r === true && eq((await stub()).sharedKeys, ["41"]), String(r));
    await setStub({ shared: false });
    r = await V(V => V.shareSetVideo(41));
    check("…share sheet closed without sharing: false", r === false, String(r));

    // --- Storage, permissions ---
    r = await V(V => V.setVideoStorage());
    check("storage: count and total bytes", eq(r, { count: 4, totalBytes: 5000 + 1000 + 2500 + 2500 }), JSON.stringify(r));
    r = await V(V => V.videoPermissions());
    check("permissions: camera and microphone", eq(r, { camera: "granted", microphone: "prompt" }), JSON.stringify(r));

    // --- Delete ---
    r = await V(async V => {
        await V.deleteSetVideos([{ id: 41 }, "42", "404"]);
        return [V.hasSetVideo(41), V.hasSetVideo(42), V.hasSetVideo(43)];
    });
    s = await stub();
    check("delete: those sets' videos gone (a missing one skipped), others kept",
        eq(r, [false, false, true]) && eq(Object.keys(s.videos).sort(), ["43", "99"]), JSON.stringify(r) + " " + JSON.stringify(s.videos));
    const n = (await calls()).length;
    await V(V => V.deleteSetVideos([]));
    check("…nothing to delete: the phone isn't asked", (await calls()).length === n);

    // --- Changed on the phone behind the page's back; a reload ---
    await page.evaluate(() => { window.__videoStub.videos["7"] = 300; });
    r = await V(V => V.allSetVideoKeys());
    check("allSetVideoKeys reads the phone again", eq([...r].sort(), ["43", "7", "99"]), JSON.stringify(r));
    await page.reload();
    await t.openHome();
    r = await V(async V => [V.hasSetVideo(43), (await V.loadSetVideos()).size, V.hasSetVideo(43)]);
    check("after a reload: unknown until loaded, then the phone's videos (kept by the stub)", eq(r, [false, 2, true]), JSON.stringify(r));
});
