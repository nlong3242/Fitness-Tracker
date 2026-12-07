/* A stand-in for the iPhone app's native bridge (window.Capacitor with
   nativePromise), answering like @capgo/capacitor-health on iOS, so the
   Steps parts of the app (utils/health.js, utils/steps.js) can be tested in
   Chrome.

     const { installHealthStub, setStubSteps } = require("./healthStub.cjs");
     await installHealthStub(page, { steps: { "2026-11-28": 12000 }, asked: true });
     await setStubSteps(page, iso => iso.endsWith("-01") ? 0 : 8000);

   steps: the day's total for a local "YYYY-MM-DD", as an object (days not
     in it have none) or a function (iso) => n. A function is sent to the
     page as its source, so it can only use its argument (no variables from
     the test). Default: none on any day.
   asked: true says Apple's permission screen was shown before (the app's
     localStorage flag), false says not yet; left out, the flag is left as
     it is.
   failQuery: true makes queryAggregated fail (Health couldn't be read),
     until installed again without it.

   Installed once the app has started: the app picks its API address at
   start from whether it runs in the native shell, and must keep talking to
   the test server. A reload keeps the stub (put back once the app's modules
   have loaded, before it draws a page), with the latest steps.

   dayIso(offset) and lastDays([...]) build the dates for `steps`.

   focus: also answer as the WorkoutFocus plugin (Block apps, utils/focus.js),
     starting from { authorized, allowedCount, grant } (grant: whether
     Apple's permission sheet says yes; pickAllowedApps answers with
     pickCount, 3 by default). Kept over a reload in
     window.__focusStub, which also says whether apps are blocking.
     Left out, WorkoutFocus calls fail, as in a build without it. block
     keeps endsAt; pause lifts it until the next unblock, and block is
     refused meanwhile (paused), as on the phone.
   With focus, Reminders answers too (the app's local notifications):
     window.__reminders holds those scheduled and not yet cancelled, by id:
     { at, title, body }. focus.notify: the permission, "granted" (default),
     "prompt" or "denied"; request turns "prompt" into "granted".
     focus.denied: Screen Time permission refused.
   video: also answer as the SetVideo plugin (set videos, utils/setVideo.js),
     starting from { videos: { key: bytes }, camera, microphone, photos
     (each "granted" default, "denied" or "prompt"), record, pick (what the next
     record / pick answers: "saved" default, or a reason: "cancelled",
     "denied", "no-camera", "failed"), shared (what share answers,
     true default), bytes (a new video's size, 1000 default),
     pickProgress (fractions a saved pick sends as "pickProgress" events
     first, e.g. [0, 0.45, 1]; with pickHold it stops after the second
     to last until window.__videoStub.release is true; with trimHold it
     sends them all, then waits for release before answering, as the
     trim screen stays open after the video has come over; trimOpen is
     true meanwhile) }. Like the
     plugin, a key that isn't letters, digits, "-" and "_" is refused
     ("bad-key"). Kept over a reload in window.__videoStub; play and
     share add the key to its played / sharedKeys lists (share also its
     name to sharedNames). With processing: true, a saved record / pick
     answers { saved, processing } and the video waits in its making list
     (listed with processing: true) until the test calls
     window.__videoStubFinish(key, saved), which sends "processed"
     { key, saved, hasVideo } as the plugin does. Left out,
     SetVideo calls fail, as in a build without it.
     Backup (utils/setVideoBackup.js): seconds { key: length } (30
     default) for describe, whose plan follows SetVideoBackupLogic.swift
     (over 121 s "too-long", over 6 Mbps or 80 MB "process", else
     "upload"); reprocess puts the key in making at a quarter of its
     size; upload records { key, uploadId, url, wifiOnly } in uploads
     and lists the key in uploading until the test calls
     window.__videoStubUploaded(key, ok, status), which sends "uploaded"
     { key, uploadId, ok, status }; download sends "downloadProgress"
     0.4 then keeps the key at downloadBytes (1000 default) as the
     plugin does, or answers { saved: false } with downloadFail.
   permissionsIntro: true leaves the first-launch Permissions page to
     show; left out, it's marked seen, so it doesn't cover other tests.

   window.__healthCalls lists every call: { plugin, method, options }.
   Like HealthKit, queryAggregated leaves out the days with none, and a
   sample starts at the day's local midnight. */

const KEY = "__healthStub";

// Runs in the page: at the start of every load (put back after a reload)
// and once when installed.
function stubInPage(key, now) {
    let saved;
    try { saved = JSON.parse(sessionStorage.getItem(key)); } catch (e) { return; }
    if (!saved) return;
    const iso = d => d.toLocaleDateString("en-CA");
    const stepsFor = day => {
        const s = window.__stubSteps;
        const n = typeof s === "function" ? s(day) : (s || {})[day];
        return Math.round(Number(n) || 0);
    };
    window.__stubSteps = saved.fn ? new Function("return (" + saved.fn + ")")() : saved.map;
    window.__stubFailQuery = !!saved.failQuery;
    window.__focusStub = saved.focus || null;
    window.__videoStub = saved.video || null;
    window.__videoStubFinish = (key, ok) => window.Capacitor.nativePromise("SetVideo", "__finish", { key, saved: ok });
    window.__videoStubUploaded = (key, ok, status) => window.Capacitor.nativePromise("SetVideo", "__uploaded", { key, ok, status });
    if (!window.__healthCalls) window.__healthCalls = [];
    const install = () => {
        window.Capacitor = {
            isNativePlatform: () => true,
            // Plugin events (notifyListeners), sent by the stand-ins below.
            addListener: (plugin, event, fn) => {
                (window.__capListeners = window.__capListeners || []).push({ plugin, event, fn });
                return { remove() {} };
            },
            nativePromise: async (plugin, method, options) => {
                window.__healthCalls.push({ plugin, method, options });
                if (plugin === "WorkoutFocus" && saved.focus) {
                    const f = saved.focus;
                    const keep = () => sessionStorage.setItem(key, JSON.stringify(saved));
                    window.__focusStub = f;
                    if (method === "status") return { available: true, authorized: !!f.authorized, denied: !f.authorized && !!f.denied, allowedCount: f.allowedCount || 0, blocking: !!f.blocking, paused: !!f.paused };
                    if (method === "authorize") { f.authorized = f.grant !== false; keep(); return { authorized: f.authorized }; }
                    if (method === "pickAllowedApps") { f.allowedCount = f.pickCount ?? 3; keep(); return { allowedCount: f.allowedCount, saved: true }; }
                    if (method === "block") {
                        if (f.authorized && !f.paused) { f.blocking = true; f.endsAt = options.endsAt; }
                        keep();
                        return { blocking: !!f.blocking };
                    }
                    if (method === "unblock") { f.blocking = false; f.paused = false; f.endsAt = null; keep(); return { blocking: false }; }
                    if (method === "pause") { f.blocking = false; f.paused = true; f.endsAt = null; keep(); return { blocking: false, paused: true }; }
                    throw new Error("unexpected " + method);
                }
                if (plugin === "Reminders" && saved.focus) {
                    if (!window.__reminders) window.__reminders = {};
                    const f = saved.focus;
                    const keep = () => sessionStorage.setItem(key, JSON.stringify(saved));
                    if (method === "status") return { status: f.notify || "granted" };
                    if (method === "request") {
                        if (!f.notify || f.notify === "prompt") f.notify = "granted";
                        keep();
                        return { granted: f.notify === "granted" };
                    }
                    if (method === "openSettings") { window.__openedSettings = (window.__openedSettings || 0) + 1; return {}; }
                    if (method === "schedule") { window.__reminders[options.id] = { at: options.at, title: options.title, body: options.body }; return {}; }
                    if (method === "cancel") { for (const id of options.ids) delete window.__reminders[id]; return {}; }
                    throw new Error("unexpected " + method);
                }
                if (plugin === "SetVideo" && saved.video) {
                    const v = saved.video;
                    const keep = () => sessionStorage.setItem(key, JSON.stringify(saved));
                    const ok = k => typeof k === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(k);
                    v.videos = v.videos || {};
                    v.played = v.played || [];
                    v.sharedKeys = v.sharedKeys || [];
                    v.sharedNames = v.sharedNames || [];
                    window.__videoStub = v;
                    const access = () => ({ camera: v.camera || "granted", microphone: v.microphone || "granted", photos: v.photos || "granted" });
                    if (method === "status") return access();
                    if (method === "askPhotos") {
                        if ((v.photos || "granted") === "prompt") v.photos = v.answer || "granted";
                        keep();
                        return access();
                    }
                    // Apple's questions: one not asked yet gets v.answer (default granted).
                    if (method === "askAccess") {
                        for (const k of ["camera", "microphone"]) if ((v[k] || "granted") === "prompt") v[k] = v.answer || "granted";
                        keep();
                        return access();
                    }
                    v.making = v.making || {};
                    if (method === "list") {
                        const keys = [...new Set([...Object.keys(v.videos), ...Object.keys(v.making)])].sort();
                        const videos = keys.map(k => {
                            const item = { key: k, bytes: v.videos[k] || 0 };
                            if (k in v.making) item.processing = true;
                            return item;
                        });
                        return { videos, totalBytes: videos.reduce((n, x) => n + x.bytes, 0) };
                    }
                    if (method === "remove") {
                        for (const k of options.keys || []) if (ok(k)) { delete v.videos[k]; delete v.making[k]; if (v.uploading) delete v.uploading[k]; }
                        keep();
                        return {};
                    }
                    v.uploads = v.uploads || [];
                    v.uploading = v.uploading || {};
                    if (method === "uploading") return { keys: Object.keys(v.uploading).sort() };
                    if (method === "describe") {
                        const videos = (options.keys || []).filter(k => k in v.videos).map(k => {
                            const bytes = v.videos[k], seconds = (v.seconds || {})[k] ?? 30;
                            const plan = seconds > 121 ? "too-long" : (bytes > 80 * 1024 * 1024 || bytes * 8 / seconds > 6e6) ? "process" : "upload";
                            return { key: k, bytes, seconds, plan };
                        });
                        return { videos };
                    }
                    // The test's window.__videoStubUploaded: an upload is done.
                    if (method === "__uploaded") {
                        const up = v.uploading[options.key];
                        if (!up) return {};
                        delete v.uploading[options.key];
                        keep();
                        (window.__capListeners || []).filter(l => l.plugin === "SetVideo" && l.event === "uploaded")
                            .forEach(l => l.fn({ key: options.key, uploadId: up.uploadId, ok: !!options.ok, status: options.status ?? (options.ok ? 200 : 0) }));
                        return {};
                    }
                    // The test's window.__videoStubFinish: a video being made is done.
                    if (method === "__finish") {
                        const k = options.key;
                        if (!(k in v.making)) return {};
                        if (options.saved) v.videos[k] = v.making[k];
                        delete v.making[k];
                        keep();
                        (window.__capListeners || []).filter(l => l.plugin === "SetVideo" && l.event === "processed")
                            .forEach(l => l.fn({ key: k, saved: !!options.saved, hasVideo: k in v.videos }));
                        return {};
                    }
                    if (!ok(options.key) && method !== "rename") throw new Error("bad-key");
                    if (method === "record" || method === "pick") {
                        let answer = v[method] || "saved";
                        if (method === "record" && v.camera === "denied") answer = "denied";
                        // A pick asks for Photos first, as the plugin does.
                        if (method === "pick" && v.photos === "prompt") { v.photos = v.answer || "granted"; keep(); }
                        if (answer !== "saved") return { saved: false, reason: answer };
                        if (method === "pick" && v.pickProgress) {
                            const send = fraction => (window.__capListeners || [])
                                .filter(l => l.plugin === "SetVideo" && l.event === "pickProgress")
                                .forEach(l => l.fn({ key: options.key, fraction }));
                            const steps = v.pickProgress;
                            for (let i = 0; i < steps.length; i++) {
                                if (v.pickHold && i === steps.length - 1) {
                                    while (!window.__videoStub.release) await new Promise(r => setTimeout(r, 50));
                                }
                                send(steps[i]);
                                await new Promise(r => setTimeout(r, 20));
                            }
                        }
                        if (v.trimHold) {
                            window.__videoStub.trimOpen = true;
                            while (!window.__videoStub.release) await new Promise(r => setTimeout(r, 50));
                            window.__videoStub.trimOpen = false;
                        }
                        if (v.processing) {
                            v.making[options.key] = v.bytes || 1000;
                            keep();
                            return { saved: true, processing: true };
                        }
                        v.videos[options.key] = v.bytes || 1000;
                        keep();
                        return { saved: true };
                    }
                    if (method === "play") {
                        if (!(options.key in v.videos)) return { played: false };
                        v.played.push(options.key);
                        keep();
                        return { played: true };
                    }
                    if (method === "share") {
                        if (!(options.key in v.videos)) return { completed: false };
                        v.sharedKeys.push(options.key);
                        v.sharedNames.push(options.name ?? null);
                        keep();
                        const completed = v.shared !== false;
                        return completed ? { completed, activity: "com.apple.UIKit.activity.SaveToCameraRoll" } : { completed };
                    }
                    if (method === "reprocess") {
                        if (!(options.key in v.videos)) return { processing: false };
                        v.making[options.key] = Math.round(v.videos[options.key] / 4);
                        keep();
                        return { processing: true };
                    }
                    if (method === "upload") {
                        if (!(options.key in v.videos)) return { started: false };
                        const up = { key: options.key, uploadId: options.uploadId, url: options.url, wifiOnly: options.wifiOnly };
                        v.uploads.push(up);
                        v.uploading[options.key] = up;
                        keep();
                        return { started: true };
                    }
                    if (method === "download") {
                        (window.__capListeners || []).filter(l => l.plugin === "SetVideo" && l.event === "downloadProgress")
                            .forEach(l => l.fn({ key: options.key, fraction: 0.4 }));
                        await new Promise(r => setTimeout(r, 50));
                        if (v.downloadFail) return { saved: false };
                        v.videos[options.key] = v.downloadBytes || 1000;
                        keep();
                        return { saved: true, bytes: v.videos[options.key] };
                    }
                    if (method === "rename") {
                        if (!ok(options.from) || !ok(options.to)) throw new Error("bad-key");
                        const file = options.from in v.videos, job = options.from in v.making;
                        if (!file && !job) return { renamed: false };
                        if (options.from !== options.to) {
                            if (file) { v.videos[options.to] = v.videos[options.from]; delete v.videos[options.from]; }
                            if (job) { v.making[options.to] = v.making[options.from]; delete v.making[options.from]; }
                        }
                        keep();
                        return { renamed: true };
                    }
                    throw new Error("unexpected " + method);
                }
                if (plugin !== "Health") throw new Error("unexpected plugin " + plugin);
                if (method === "requestAuthorization") {
                    return { readAuthorized: ["steps"], readDenied: [], writeAuthorized: [], writeDenied: [] };
                }
                if (method === "queryAggregated") {
                    if (window.__stubFailQuery) throw new Error("Health couldn't be read");
                    const start = new Date(options.startDate), end = new Date(options.endDate);
                    const samples = [];
                    for (let d = new Date(start.getFullYear(), start.getMonth(), start.getDate()); d < end;
                        d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
                        const n = stepsFor(iso(d));
                        if (!n) continue;   // like HealthKit: a day with none isn't listed
                        const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
                        samples.push({ startDate: d.toISOString(), endDate: next.toISOString(), value: n, unit: "count" });
                    }
                    return { samples };
                }
                throw new Error("unexpected " + method);
            }
        };
    };
    if (now || document.readyState !== "loading") install();
    // After the app's modules have run (they're deferred), so it keeps the
    // test server's address; before it draws (that waits on the server).
    else document.addEventListener("DOMContentLoaded", install, { once: true });
}

const registered = new WeakSet();

function toSaved(steps) {
    if (typeof steps === "function") return { fn: steps.toString(), map: null };
    return { fn: null, map: steps || {} };
}

async function installHealthStub(page, { steps, asked, failQuery = false, focus = null, video = null, permissionsIntro = false } = {}) {
    if (!registered.has(page)) {
        registered.add(page);
        await page.evaluateOnNewDocument(stubInPage, KEY, false);
    }
    await page.evaluate((key, saved, asked, intro) => {
        sessionStorage.setItem(key, JSON.stringify(saved));
        window.__healthCalls = [];
        try {
            if (intro) localStorage.removeItem("fitness.permissionsIntroSeen");
            else localStorage.setItem("fitness.permissionsIntroSeen", "1");
            if (asked === true) localStorage.setItem("fitness.healthStepsAsked", "1");
            if (asked === false) localStorage.removeItem("fitness.healthStepsAsked");
        } catch (e) { /* the app then asks */ }
    }, KEY, { ...toSaved(steps), failQuery, focus, video }, asked, permissionsIntro);
    await page.evaluate(stubInPage, KEY, true);
}

// The local "YYYY-MM-DD" of `offset` days from today (-1 yesterday), as the
// page sees it (the test and Chrome share the machine's time zone).
function dayIso(offset = 0) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).toLocaleDateString("en-CA");
}

// Steps for the last days, today last: lastDays([3000, 0, 7421]) is
// { <2 days ago>: 3000, <yesterday>: 0, <today>: 7421 }.
function lastDays(counts) {
    const map = {};
    counts.forEach((n, i) => { map[dayIso(i - (counts.length - 1))] = n; });
    return map;
}

// New step totals for the installed stub (same forms as installHealthStub's).
async function setStubSteps(page, steps) {
    await page.evaluate((key, saved) => {
        const was = JSON.parse(sessionStorage.getItem(key) || "{}");
        sessionStorage.setItem(key, JSON.stringify({ ...was, ...saved }));
        window.__stubSteps = saved.fn ? new Function("return (" + saved.fn + ")")() : saved.map;
    }, KEY, toSaved(steps));
}

module.exports = { installHealthStub, setStubSteps, dayIso, lastDays };
