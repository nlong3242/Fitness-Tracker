/* Set video backup, iPhone app only: with it on, each of this account's
   set videos is copied to the server's storage (Cloudflare R2, through
   the server: SetVideoService), so the account's other phones can show
   and download it. The phone's copy stays the main one.

   - Asked once, after the first video saved (offerSetVideoBackup), and
     in Settings › Set videos (on/off, Wi-Fi only, on by default).
   - What goes up: a video of a saved set (a draft waits for its set), not
     still being made, that changed here since this phone last uploaded or
     downloaded it (synced: key → bytes then), or that was never synced
     and the set has none backed up. Two phones never undo each other:
     - a set whose backed-up video differs from one never synced here (the
       other phone's, say) keeps both: this phone's stays here only;
     - a synced one whose backed-up video changed since (replaced on the
       other phone) is deleted here: it downloads again when played;
     - a synced one no longer backed up (deleted on the other phone, or
       the oldest gone past 3 GB) isn't sent again.
     One kept from before processing existed (a big
     raw recording) is processed first, whole (the plugin's describe says
     which); over 2:00 it stays on this phone only.
   - How: the server hands out an upload link (upload-url), the plugin
     PUTs the file in the background (iOS carries it on with the app
     closed; Wi-Fi only waits for Wi-Fi), its "uploaded" event comes
     (held until the page listens), and complete says it's there. A
     complete that can't be made (offline) is kept and tried again.
   - When: at the start, back to the app, a video made, backup turned on.
     A run while one is going runs once more afterwards. Any failure
     leaves the rest for next time.
   - The other way: the backed-up list (GET /set-videos, kept in memory)
     says which sets have a video on another phone only (backedUpOnly):
     their rows show it, and Play or Share downloads it first
     (fetchSetVideo).

   Nothing here throws; in a browser it's all off. */

import { nativeCall } from "./native.js";
import { KEYS, readJson, writeJson } from "./storage.js";
import {
    fetchBackedUpVideos, requestVideoUpload, completeVideoUpload, videoDownloadUrl, deleteBackedUpVideo
} from "../api.js";
import {
    setVideosAvailable, ensureVideoAccount, videoAccount, videoKey, setIdOfKey, hasSetVideo, mySetVideos,
    downloadSetVideo, deleteSetVideos, onSetVideoChange, tellSetVideoChange
} from "./setVideo.js";
import { showConfirmModal } from "../components/modals.js";

const PLUGIN = "SetVideo";
// The server's limit (SetVideoService.MAX_BYTES).
export const BACKUP_MAX_BYTES = 80 * 1024 * 1024;

function call(method, options) {
    return nativeCall(PLUGIN, method, options);
}

// ---- Settings, per account ----

function allSettings() {
    const all = readJson(KEYS.videoBackup);
    return all && typeof all === "object" ? all : {};
}

/* This account's { on, wifiOnly, asked, reprocessed: [key], completes:
   [{ key, setId, uploadId }], synced: { key: bytes } }; all off/empty
   until the account is known. */
export function backupSettings() {
    const mine = videoAccount() ? allSettings()[videoAccount()] : null;
    return {
        on: !!(mine && mine.on),
        wifiOnly: !mine || mine.wifiOnly !== false,
        asked: !!(mine && mine.asked),
        reprocessed: (mine && Array.isArray(mine.reprocessed)) ? mine.reprocessed : [],
        completes: (mine && Array.isArray(mine.completes)) ? mine.completes : [],
        synced: (mine && mine.synced && typeof mine.synced === "object") ? mine.synced : {}
    };
}

function saveSettings(change) {
    if (!videoAccount()) return;
    const all = allSettings();
    all[videoAccount()] = { ...backupSettings(), ...change };
    writeJson(KEYS.videoBackup, all);
}

export async function setBackupOn(on) {
    if (!(await ensureVideoAccount())) return;
    saveSettings({ on: !!on, asked: true });
    if (on) backUpSetVideos();
}

export async function setBackupWifiOnly(wifiOnly) {
    if (!(await ensureVideoAccount())) return;
    saveSettings({ wifiOnly: !!wifiOnly });
}

// ---- What's backed up ----

// Set id → bytes of its backed-up video; whether the server can back up.
const remote = new Map();
let available = false;
let remoteLoaded = null;
let totals = { totalBytes: 0, capBytes: 0 };

// Whether this server backs videos up (known once loadBackedUp has run).
export function backupAvailable() {
    return available;
}

/* The backed-up list, once (again with force). Sets whose state changed
   are told (tellSetVideoChange), so their rows redraw. → the set id →
   bytes map, or null if it couldn't be read (offline). */
export function loadBackedUp(force) {
    if (!setVideosAvailable()) return Promise.resolve(null);
    if (remoteLoaded && !force) return remoteLoaded;
    remoteLoaded = ensureVideoAccount().then(function(account) {
        if (!account) throw new Error("no account");
        return fetchBackedUpVideos();
    }).then(function(listing) {
        const before = new Map(remote);
        remote.clear();
        for (const v of listing.videos || []) remote.set(Number(v.setId), Number(v.bytes) || 0);
        available = !!listing.available;
        totals = { totalBytes: Number(listing.totalBytes) || 0, capBytes: Number(listing.capBytes) || 0 };
        for (const id of new Set([...before.keys(), ...remote.keys()])) {
            if (before.has(id) !== remote.has(id)) tellSetVideoChange(videoKey(id));
        }
        return remote;
    }).catch(function() {
        remoteLoaded = null;
        return null;
    });
    return remoteLoaded;
}

function setIdOf(setOrKey) {
    const key = videoKey(setOrKey);
    return key ? setIdOfKey(key) : null;
}

export function isBackedUp(setOrKey) {
    const id = setIdOf(setOrKey);
    return id !== null && remote.has(id);
}

// Backed up from another phone, not on this one (yet).
export function backedUpOnly(setOrKey) {
    return isBackedUp(setOrKey) && !hasSetVideo(setOrKey);
}

/* For Settings: { count, totalBytes, capBytes, uploading, phoneOnly }:
   what's backed up, how many are going up now, and how many of this
   phone's stay here (over 2:00). */
export async function backupStorage() {
    await loadBackedUp(true);
    let uploading = 0;
    try {
        const mine = new Set((await mySetVideos()).map(v => v.key));
        const { keys } = await call("uploading");
        uploading = (keys || []).filter(k => mine.has(k)).length;
    } catch (e) { /* none counted */ }
    return { count: remote.size, ...totals, uploading, phoneOnly: phoneOnly.size };
}

/* A video saved here (recorded, chosen, or a draft's moved to its set):
   it's this phone's to back up, even over one backed up from another. */
export function videoChangedHere(setOrKey) {
    const key = videoKey(setOrKey);
    if (!key || setIdOfKey(key) === null) return;
    saveSettings({ synced: { ...backupSettings().synced, [key]: -1 } });
}

// ---- Up ----

let running = null;
let again = false;
// Keys over 2:00, kept on this phone only (counted for Settings).
const phoneOnly = new Set();

/* Backs up what isn't yet (see the top). → { started } or null if it
   couldn't run (off, a browser, offline, not set up on the server). */
export function backUpSetVideos() {
    if (!setVideosAvailable()) return Promise.resolve(null);
    if (running) {
        again = true;
        return running;
    }
    running = backUpOnce().catch(() => null).finally(function() {
        running = null;
        if (again) {
            again = false;
            backUpSetVideos();
        }
    });
    return running;
}

async function backUpOnce() {
    if (!(await ensureVideoAccount())) return null;
    await finishCompletes();
    if (!(await loadBackedUp(true)) || !available) return null;

    const busy = new Set(((await call("uploading")).keys) || []);
    const local = await mySetVideos();
    const completing = new Set(backupSettings().completes.map(c => c.key));
    const synced = {};
    for (const [key, bytes] of Object.entries(backupSettings().synced)) {
        if (local.some(v => v.key === key) || busy.has(key)) synced[key] = bytes;
    }
    const waiting = [], stale = [];
    for (const v of local) {
        const id = setIdOfKey(v.key);
        if (id === null || v.processing || busy.has(v.key) || completing.has(v.key)) continue;
        const was = synced[v.key], there = remote.get(id);
        if (was === undefined) {
            if (there === undefined) waiting.push(v);
            else if (there === v.bytes) synced[v.key] = v.bytes;
        } else if (was !== v.bytes) {
            waiting.push(v);
        } else if (there !== undefined && there !== v.bytes) {
            stale.push(v.key);
            delete synced[v.key];
        }
    }
    saveSettings({ synced });
    if (stale.length) {
        await deleteSetVideos(stale);
        for (const key of stale) tellSetVideoChange(key);
    }
    // Off: only the above (a replaced video not kept stale here).
    if (!backupSettings().on) return null;
    if (!waiting.length) return { started: 0 };

    const { videos } = await call("describe", { keys: waiting.map(v => v.key) });
    const settings = backupSettings();
    const stillHere = new Set((videos || []).map(v => v.key));
    // Keys no longer on the phone are forgotten.
    const reprocessed = settings.reprocessed.filter(k => stillHere.has(k) || busy.has(k));
    let started = 0;
    for (const video of videos || []) {
        let plan = video.plan;
        if (plan === "too-long") phoneOnly.add(video.key);
        else phoneOnly.delete(video.key);
        if (plan === "process") {
            // Made smaller once; "processed" then starts the backup again.
            // Still big after that (a lot of movement): sent as it is if the
            // server takes it.
            if (!reprocessed.includes(video.key)) {
                reprocessed.push(video.key);
                saveSettings({ reprocessed });
                await call("reprocess", { key: video.key }).catch(() => null);
                continue;
            }
            if (video.bytes > BACKUP_MAX_BYTES) continue;
            plan = "upload";
        }
        if (plan !== "upload") continue;
        let link;
        try {
            link = await requestVideoUpload(setIdOfKey(video.key), video.bytes, video.seconds);
        } catch (e) {
            // Not set up (503) or offline: the rest wait too. A set gone (404)
            // or a video refused (400): the next one.
            if (e.status === 503 || !e.status) break;
            continue;
        }
        const result = await call("upload", {
            key: video.key, uploadId: link.uploadId, url: link.url, wifiOnly: settings.wifiOnly
        }).catch(() => null);
        if (result && result.started) started++;
    }
    saveSettings({ reprocessed });
    return { started };
}

// An upload done: the server is told; kept to tell again if it can't be.
async function uploaded(data) {
    if (!data || typeof data.key !== "string") return;
    const setId = setIdOfKey(data.key);
    if (setId === null) return;   // another account's (logged out meanwhile)
    if (!data.ok) {
        // The link ran out (waiting for Wi-Fi): a new one next time.
        if (data.status === 403) backUpSetVideos();
        return;
    }
    const completes = backupSettings().completes.filter(c => c.key !== data.key);
    completes.push({ key: data.key, setId, uploadId: Number(data.uploadId) });
    saveSettings({ completes });
    await finishCompletes();
}

async function finishCompletes() {
    const left = [];
    for (const c of backupSettings().completes) {
        try {
            const video = await completeVideoUpload(c.setId, c.uploadId);
            remote.set(c.setId, Number(video.bytes) || 0);
            saveSettings({ synced: { ...backupSettings().synced, [c.key]: Number(video.bytes) || 0 } });
            tellSetVideoChange(c.key);
        } catch (e) {
            // Offline: kept. Refused (gone, not there, too big): dropped, and a
            // video still not backed up goes up again on the next run.
            if (!e.status) left.push(c);
        }
    }
    saveSettings({ completes: left });
}

// ---- Down ----

/* Makes sure the set's video is on this phone: downloaded from the backup
   if it's only there. onProgress(fraction) while it comes. → true if it's
   on the phone now. */
export async function fetchSetVideo(setOrKey, onProgress) {
    if (hasSetVideo(setOrKey)) return true;
    const id = setIdOf(setOrKey);
    if (id === null || !remote.has(id)) return false;
    try {
        const { url } = await videoDownloadUrl(id);
        const saved = await downloadSetVideo(setOrKey, url, onProgress);
        if (saved) {
            saveSettings({ synced: { ...backupSettings().synced, [videoKey(setOrKey)]: remote.get(id) } });
            tellSetVideoChange(videoKey(setOrKey));
        }
        return saved;
    } catch (e) {
        if (e.status === 404) {
            remote.delete(id);
            tellSetVideoChange(videoKey(setOrKey));
        }
        return false;
    }
}

// The set's backed-up video deleted (Delete video). Never throws.
export async function deleteBackup(setOrKey) {
    const id = setIdOf(setOrKey);
    if (id === null) return;
    if (remote.delete(id)) tellSetVideoChange(videoKey(setOrKey));
    try {
        await deleteBackedUpVideo(id);
    } catch (e) { /* offline: it stays backed up; the set's ⋮ can try again */ }
}

// ---- Asking, and starting ----

let offering = false;

/* After a video is saved: the one question, if not asked yet and the
   server can back up. */
export async function offerSetVideoBackup() {
    if (!setVideosAvailable() || offering) return;
    if (!(await ensureVideoAccount()) || backupSettings().asked) return;
    await loadBackedUp();
    if (!available || backupSettings().asked) return;
    offering = true;
    try {
        saveSettings({ asked: true });
        const yes = await showConfirmModal(
            "Back up your set videos so you can see them on your other phones? Wi-Fi only; you can change it in Settings › Set videos.",
            "Back up", "Not now");
        if (yes) await setBackupOn(true);
    } finally {
        offering = false;
    }
}

let started = false;

// At the app's start (main.js): listens for uploads done and videos made,
// and backs up whatever is waiting.
export function startSetVideoBackup() {
    if (!setVideosAvailable() || started) return;
    started = true;
    try {
        if (typeof window.Capacitor.addListener === "function") {
            window.Capacitor.addListener(PLUGIN, "uploaded", uploaded);
        }
    } catch (e) { /* uploads still finish; the next run sees what's missing */ }
    onSetVideoChange(function(change) {
        if (change.saved && change.mine && !change.backup) backUpSetVideos();
    });
    backUpSetVideos();
}
