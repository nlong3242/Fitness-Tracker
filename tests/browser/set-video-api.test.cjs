/* utils/setVideo.js, run in the page against the stand-in SetVideo plugin
   (healthStub.cjs, video): in a browser nothing is called and there are no
   videos; a build without the plugin fails softly; with it, record / pick
   keep the video under the set's id and hasSetVideo knows at once,
   cancelled / refused / failed answers, a draft row's video moving to its
   set, play, share, delete, the storage figures, the permissions and a
   reload, and the account in every key (another account's videos never
   touched). No page needs all of it, so this calls the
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
        keys: await V.mySetVideoKeys(),
        perms: await V.videoPermissions(),
        capacitor: !!window.Capacitor
    }));
    check("browser: not available, every call answers 'no video' without a plugin",
        eq(r, { available: false, record: { saved: false, reason: "unavailable" }, pick: { saved: false, reason: "unavailable" },
            play: false, share: false, has: false, storage: { count: 0, totalBytes: 0, processing: 0 }, keys: [], perms: null, capacitor: false }),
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
        eq(r, { available: true, record: { saved: false, reason: "failed" }, play: false, loaded: [], storage: { count: 0, totalBytes: 0, processing: 0 }, perms: null }),
        JSON.stringify(r));

    // --- With the plugin ---
    // Keys name the account: "a<id>-<set>". OTHER is another account's
    // video on the same phone: never listed, counted, played or deleted here.
    const me = await t.api("GET", "/auth/me");
    const K = n => `a${me.id}-${n}`;
    const OTHER = `a${me.id + 1000}-41`;
    await installHealthStub(page, { video: { videos: { [K(41)]: 5000, [OTHER]: 7000 }, microphone: "prompt" } });
    r = await V(async V => {
        await V.loadSetVideos(true);
        return { has: [V.hasSetVideo(41), V.hasSetVideo({ id: 41 }), V.hasSetVideo("41"), V.hasSetVideo(42)],
            account: V.videoAccount(), kept: localStorage.getItem("fitness.videoAccount"), key: V.videoKey({ id: 41 }) };
    });
    check("loadSetVideos: asks the account once, keeps it; this account's videos, by set id, number or set",
        eq(r, { has: [true, true, true, false], account: String(me.id), kept: String(me.id), key: K(41) }), JSON.stringify(r));

    r = await V(async V => [await V.recordSetVideo({ id: 42 }), V.hasSetVideo(42)]);
    check("record: saved under the account's key for the set", eq(r, [{ saved: true }, true]) && (await stub()).videos[K(42)] === 1000, JSON.stringify(r));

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
    check("pick: saved under the set's key", eq(r, [{ saved: true }, true]) && (await stub()).videos[K(43)] === 2500, JSON.stringify(r));
    await setStub({ pickProgress: [0, 0.3, 1] });
    r = await V(async V => {
        const seen = [];
        const result = await V.chooseSetVideo(44, { onProgress: f => seen.push(f) });
        return { result, seen };
    });
    check("pick with onProgress: each fraction as Photos hands it over, then saved",
        eq(r, { result: { saved: true }, seen: [0, 0.3, 1] }), JSON.stringify(r));
    await setStub({ pick: "cancelled" });
    r = await V(async V => {
        const seen = [];
        const result = await V.chooseSetVideo(45, { onProgress: f => seen.push(f) });
        return { result, seen };
    });
    check("…cancelled: no progress at all", eq(r, { result: { saved: false, reason: "cancelled" }, seen: [] }), JSON.stringify(r));
    await page.evaluate(k => { delete window.__videoStub.videos[k]; }, K(44));
    await setStub({ pick: "saved", pickProgress: null });

    r = await V(V => V.recordSetVideo("../43"));
    check("a key the plugin refuses: 'failed', nothing kept", eq(r, { saved: false, reason: "failed" }) && Object.keys((await stub()).videos).length === 4, JSON.stringify(r));
    r = await V((V, k) => V.recordSetVideo(k), OTHER);
    check("another account's key: refused before the phone is asked", eq(r, { saved: false, reason: "failed" }) && (await stub()).videos[OTHER] === 7000, JSON.stringify(r));

    // --- Keys ---
    r = await V((V, K41, OTHER) => [V.setIdOfKey(K41), V.setIdOfKey(OTHER), V.setIdOfKey(V.draftVideoKey()), V.isDraftVideoKey(V.draftVideoKey()), V.isDraftVideoKey(K41)], K(41), OTHER);
    check("setIdOfKey: this account's set keys only; drafts are drafts", eq(r, [41, null, null, true, false]), JSON.stringify(r));

    // --- A draft row's video ---
    r = await V(async V => {
        const a = V.draftVideoKey(), b = V.draftVideoKey();
        return { a, distinct: a !== b };
    });
    check("draftVideoKey: 'a<id>-draft-' + letters and digits, a new one each time",
        r.distinct && new RegExp(`^a${me.id}-draft-[A-Za-z0-9]+$`).test(r.a), JSON.stringify(r));
    r = await V(async V => {
        const draft = V.draftVideoKey();
        const recorded = await V.recordSetVideo(draft);
        const before = V.hasSetVideo(draft);
        const attached = await V.attachDraftVideo(draft, { id: 99 });
        return { recorded, before, attached, set: V.hasSetVideo(99), draftLeft: V.hasSetVideo(draft), draft };
    });
    let s = await stub();
    check("draft: filmed before the set saved, then moved to the set's key",
        r.recorded.saved && r.before && r.attached && r.set && !r.draftLeft && K(99) in s.videos && !(r.draft in s.videos), JSON.stringify(r));
    const before = (await calls()).length;
    r = await V((V, k) => V.attachDraftVideo(k, { id: 98 }), K("draft-none"));
    check("…a draft with no video: nothing to move, the phone isn't asked", r === false && (await calls()).length === before, String(r));

    // --- Play, share ---
    r = await V(async (V, OTHER) => [await V.playSetVideo({ id: 41 }), await V.playSetVideo(404), await V.playSetVideo(OTHER)], OTHER);
    check("play: the set's video full screen; none, or another account's: false",
        eq(r, [true, false, false]) && eq((await stub()).played, [K(41)]), JSON.stringify(r));
    r = await V(V => V.shareSetVideo(41));
    check("share: completed", r === true && eq((await stub()).sharedKeys, [K(41)]), String(r));
    await setStub({ shared: false });
    r = await V(V => V.shareSetVideo(41));
    check("…share sheet closed without sharing: false", r === false, String(r));

    // --- Storage, permissions ---
    r = await V(V => V.setVideoStorage());
    check("storage: this account's count and bytes only (not the other's 7000)",
        eq(r, { count: 4, totalBytes: 5000 + 1000 + 2500 + 2500, processing: 0 }), JSON.stringify(r));
    r = await V(V => V.videoPermissions());
    check("permissions: camera, microphone and Photos", eq(r, { camera: "granted", microphone: "prompt", photos: "granted" }), JSON.stringify(r));

    // --- Delete ---
    r = await V(async (V, OTHER) => {
        await V.deleteSetVideos([{ id: 41 }, "42", "404", OTHER]);
        return [V.hasSetVideo(41), V.hasSetVideo(42), V.hasSetVideo(43)];
    }, OTHER);
    s = await stub();
    check("delete: those sets' videos gone (a missing one skipped), others kept, another account's untouched",
        eq(r, [false, false, true]) && eq(Object.keys(s.videos).sort(), [K(43), K(99), OTHER].sort()), JSON.stringify(r) + " " + JSON.stringify(s.videos));
    const n = (await calls()).length;
    await V(V => V.deleteSetVideos([]));
    check("…nothing to delete: the phone isn't asked", (await calls()).length === n);

    // --- Changed on the phone behind the page's back; a reload ---
    await page.evaluate(k => { window.__videoStub.videos[k] = 300; }, K(7));
    r = await V(V => V.mySetVideoKeys());
    check("mySetVideoKeys reads the phone again, this account's only", eq([...r].sort(), [K(43), K(7), K(99)].sort()), JSON.stringify(r));
    // (The tidy-up already ran today: at start it would delete these
    // videos, their made-up set ids being no sets on the server.)
    await page.evaluate(() => {
        const d = new Date();
        localStorage.setItem("fitness.videoTidiedOn",
            `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    });
    await page.reload();
    await t.openHome();
    r = await V(async V => [V.hasSetVideo(43), (await V.loadSetVideos()).size, V.hasSetVideo(43)]);
    check("after a reload: unknown until loaded, then the phone's videos (kept by the stub)", eq(r, [false, 3, true]), JSON.stringify(r));

    // --- Delete all (Delete account, Settings) ---
    r = await V(V => V.deleteAllMySetVideos());
    s = await stub();
    check("deleteAllMySetVideos: every one of this account's, another account's kept",
        r === 2 && eq(Object.keys(s.videos), [OTHER]), JSON.stringify({ r, videos: s.videos }));
});
