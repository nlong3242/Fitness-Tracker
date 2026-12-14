/* Videos of sets, in the iPhone app only: the SetVideo plugin
   (mobile/ios/App/App/SetVideo.swift) keeps each one as a file on the
   phone. With backup on, a copy goes to the server too, for the account's
   other phones (utils/setVideoBackup.js); this file is about the phone's.

   A video is kept under a key that names its account: "a7-123" for set
   123 of account 7, or a draft key "a7-draft-…" (draftVideoKey()) for a
   row filmed before its numbers are saved, moved to the set's key once it
   saves. The account matters because two accounts can share a phone, and
   the server answers another account's set as "not found", just as it
   answers a deleted one: only this account's own videos are ever listed,
   counted, tidied or deleted here. The account id comes from /auth/me,
   kept on the phone (KEYS.videoAccount; Log out forgets it).

   A video saved from the trim screen is processed in the background
   (mobile/ios/App/App/SetVideoProcessing.swift): until it's done its key
   counts as having a video and setVideoProcessing() says so (the badge
   shows it, Play and Share wait). onSetVideoChange(fn) is told when one
   is done, made ({ key, saved: true }) or not ({ key, saved: false,
   hasVideo }, an older video kept if there was one), also for one left
   from the app closing.

   In a browser setVideosAvailable() is false: the callers hide the video
   items, and every function here answers as if there were no videos
   (nothing is called). hasSetVideo() answers from a list kept in memory,
   filled by loadSetVideos() and kept up to date by the calls below, so
   rows can be drawn without waiting on the phone.

   A video lives as long as its set. One set deleted from its row takes its
   video at once (setRowVideo.js); anything that deletes sets in bulk runs
   the tidy-up when the server has said yes (api.js onSetsDeleted), and it
   also runs once a day, for sets deleted in a browser or on another
   device, or while the app was closed: see tidySetVideos. */

import { isNative, nativeCall } from "./native.js";
import { KEYS, readText, writeText } from "./storage.js";
import { fetchMe, existingSetIds, EXISTING_SET_IDS_MAX } from "../api.js";
import { getStartedWorkoutId } from "../session.js";
import { todayIso } from "./dates.js";

const PLUGIN = "SetVideo";

function call(method, options) {
    return nativeCall(PLUGIN, method, options);
}

export function setVideosAvailable() {
    return isNative();
}

// ---- The account ----

let account = readText(KEYS.videoAccount);
let asking = null;

// This account's id, as text, or null until it's known.
export function videoAccount() {
    return account;
}

// The account's id, asked of the server the first time. null when it
// can't be had (offline): the caller then does nothing with videos.
export function ensureVideoAccount() {
    if (account) return Promise.resolve(account);
    if (!asking) {
        asking = fetchMe().then(function(me) {
            if (me && me.id != null) {
                account = String(me.id);
                writeText(KEYS.videoAccount, account);
            }
            return account;
        }).catch(function() {
            return null;
        }).finally(function() {
            asking = null;
        });
    }
    return asking;
}

function prefix() {
    return account ? `a${account}-` : null;
}

// Whether a key is this account's.
function mine(key) {
    const p = prefix();
    return p !== null && typeof key === "string" && key.startsWith(p);
}

/* The key for a set ({ id }), a set id, or a key already made: "a7-123".
   null while the account isn't known (or for a set without an id). */
export function videoKey(setOrKey) {
    if (setOrKey == null) return null;
    if (typeof setOrKey === "object") return setOrKey.id != null && prefix() ? prefix() + setOrKey.id : null;
    const s = String(setOrKey);
    if (/^a\d+-/.test(s)) return s;
    return prefix() ? prefix() + s : null;
}

// A key for a row with no set yet ("a7-draft-…"); null while the account
// isn't known. Only letters, digits and "-" (the plugin refuses the rest).
export function draftVideoKey() {
    if (!prefix()) return null;
    const random = (globalThis.crypto && crypto.randomUUID)
        ? crypto.randomUUID().replace(/-/g, "")
        : Math.random().toString(36).slice(2) + Date.now().toString(36);
    return prefix() + "draft-" + random;
}

export function isDraftVideoKey(key) {
    return typeof key === "string" && /^a\d+-draft-/.test(key);
}

// The set id in one of this account's set keys ("a7-123" → 123), or null.
export function setIdOfKey(key) {
    if (!mine(key) || isDraftVideoKey(key)) return null;
    const id = Number(key.slice(prefix().length));
    return Number.isInteger(id) && id > 0 ? id : null;
}

// ---- What's on the phone ----

// Keys that have a video, as far as this page knows (every account's;
// only this account's keys are ever asked about), and those of them still
// being processed.
const known = new Set();
const processing = new Set();
let loaded = null;
// Whether the phone's list has been read at least once (until then, a key
// not in `known` may still have a video).
let listed = false;

export function setVideosListed() {
    return listed || !setVideosAvailable();
}

// Fills the in-memory list once (again with force), after making sure the
// account is known. Never throws: a failure leaves the list as it was.
export function loadSetVideos(force) {
    if (!setVideosAvailable()) return Promise.resolve(known);
    if (loaded && !force) return loaded;
    listenForProcessed();
    loaded = ensureVideoAccount().then(function() {
        return call("list");
    }).then(function(result) {
        known.clear();
        processing.clear();
        for (const v of (result && result.videos) || []) {
            known.add(String(v.key));
            if (v.processing) processing.add(String(v.key));
        }
        listed = true;
        return known;
    }).catch(function() {
        loaded = null;
        return known;
    });
    return loaded;
}

// This account's set ids with a video on the phone (not drafts), as far
// as this page knows (loadSetVideos first).
export function videoSetIds() {
    const ids = [];
    for (const key of known) {
        const id = setIdOfKey(key);
        if (id !== null) ids.push(id);
    }
    return ids;
}

export function hasSetVideo(setOrKey) {
    const key = videoKey(setOrKey);
    return key !== null && known.has(key);
}

// Saved from the trim screen and still being made (not playable yet).
export function setVideoProcessing(setOrKey) {
    const key = videoKey(setOrKey);
    return key !== null && processing.has(key);
}

// ---- Processing done ----

const changeListeners = new Set();
let listeningProcessed = false;

/* fn({ key, saved, hasVideo }) when a video being processed is done.
   → a function that stops telling fn. */
export function onSetVideoChange(fn) {
    changeListeners.add(fn);
    listenForProcessed();
    return function() { changeListeners.delete(fn); };
}

function listenForProcessed() {
    if (listeningProcessed || !setVideosAvailable() || typeof window.Capacitor.addListener !== "function") return;
    listeningProcessed = true;
    try {
        window.Capacitor.addListener(PLUGIN, "processed", function(data) {
            if (!data || typeof data.key !== "string") return;
            const key = data.key;
            processing.delete(key);
            const saved = !!data.saved;
            const hasVideo = saved || !!data.hasVideo;
            if (hasVideo) known.add(key);
            else known.delete(key);
            tell({ key, saved, hasVideo, mine: mine(key) });
        });
    } catch (e) { /* the badge catches up when the list is next read */ }
}

function tell(change) {
    for (const fn of [...changeListeners]) {
        try { fn(change); } catch (e) { /* one listener's trouble */ }
    }
}

/* For the backup (setVideoBackup.js): a key's video changed in a way the
   phone's list doesn't show (backed up or not any more, downloaded). Its
   rows redraw; { backup: true } so the backup doesn't start over for it. */
export function tellSetVideoChange(key) {
    tell({ key, saved: true, hasVideo: known.has(key), mine: mine(key), backup: true });
}

// ---- Recording and choosing ----

/* The camera screen (music keeps playing), then the trim screen, then the
   chosen stretch (at most 2:00, processed to 1080p30) kept under the key.
   → { saved, reason }: reason "cancelled", "denied" (camera refused: offer
   openAppSettings, reminders.js), "no-camera", "failed" or "unavailable" (a browser). */
export async function recordSetVideo(setOrKey) {
    return keep(setOrKey, "record");
}

/* The photo picker (videos only), then the trim screen, the chosen stretch
   kept under the key as recordSetVideo's is. onProgress(fraction 0–1):
   once one is chosen, as Photos hands it over (the slow part for a long
   one, or one in iCloud), 1 when the trim screen opens; not called if
   the picker is cancelled. */
export async function chooseSetVideo(setOrKey, { onProgress } = {}) {
    return keep(setOrKey, "pick", onProgress);
}

// pickProgress events from the plugin, to the call waiting on that key.
const progressFor = new Map();
let listening = false;

function listenForProgress() {
    if (listening || typeof window.Capacitor.addListener !== "function") return;
    listening = true;
    try {
        window.Capacitor.addListener(PLUGIN, "pickProgress", function(data) {
            const fn = data && progressFor.get(data.key);
            if (fn) fn(Math.min(1, Math.max(0, Number(data.fraction) || 0)));
        });
    } catch (e) { /* no progress shown: the video still saves */ }
}

async function keep(setOrKey, method, onProgress) {
    if (!setVideosAvailable()) return { saved: false, reason: "unavailable" };
    await ensureVideoAccount();
    const key = videoKey(setOrKey);
    if (!mine(key)) return { saved: false, reason: "failed" };
    if (onProgress) {
        listenForProgress();
        progressFor.set(key, onProgress);
    }
    try {
        const result = await call(method, { key });
        if (result && result.saved) {
            known.add(key);
            if (result.processing) processing.add(key);
            return result.processing ? { saved: true, processing: true } : { saved: true };
        }
        return { saved: false, reason: (result && result.reason) || "failed" };
    } catch (e) {
        return { saved: false, reason: "failed" };
    } finally {
        if (onProgress) progressFor.delete(key);
    }
}

// ---- Watching and sharing ----

// Full screen. → true if it played (false: no video under the key).
export async function playSetVideo(setOrKey) {
    if (!setVideosAvailable()) return false;
    const key = videoKey(setOrKey);
    if (!mine(key)) return false;
    try {
        const { played } = await call("play", { key });
        return !!played;
    } catch (e) {
        return false;
    }
}

/* The name a shared video goes by, "Barbell Bench Press - Set 2 - 7 Dec
   2026", instead of its key ("a7-123" names the account). day: the
   workout's YYYY-MM-DD, today if left out. */
export function videoShareName(exerciseName, setLabel, day) {
    const [y, m, d] = (day || todayIso()).split("-").map(Number);
    const date = new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    return [exerciseName, setLabel ? `Set ${setLabel}` : "", date]
        .map(part => String(part || "").trim()).filter(Boolean).join(" - ");
}

/* The share sheet ("Save Video" puts it in Photos). name: what the file is
   called there (videoShareName); the phone keeps it under its key. → true
   if shared. */
export async function shareSetVideo(setOrKey, name) {
    if (!setVideosAvailable()) return false;
    const key = videoKey(setOrKey);
    if (!mine(key)) return false;
    try {
        const { completed } = await call("share", name ? { key, name } : { key });
        return !!completed;
    } catch (e) {
        return false;
    }
}

// ---- Moving and deleting ----

// Moves a video to another key (replacing any video there). → true if
// there was one to move; false without asking the phone if this page
// knows of none under fromKey.
export async function moveSetVideo(fromKey, toKey) {
    const from = videoKey(fromKey), to = videoKey(toKey);
    if (!setVideosAvailable() || !mine(from) || !mine(to) || !known.has(from)) return false;
    if (from === to) return true;
    try {
        const { renamed } = await call("rename", { from, to });
        const wasProcessing = processing.delete(from);
        known.delete(from);
        if (renamed) {
            known.add(to);
            if (wasProcessing) processing.add(to);
            else processing.delete(to);
        }
        return !!renamed;
    } catch (e) {
        return false;
    }
}

// A draft row's video, now that its set has an id. Replaces any video the
// set had. → true if there was one to move.
export function attachDraftVideo(draftKey, set) {
    return moveSetVideo(draftKey, set);
}

// Deletes the videos of these sets or keys (those with none are skipped;
// another account's never). Never throws: a set is deleted whether or not
// its video could be.
export async function deleteSetVideos(setsOrKeys) {
    if (!setVideosAvailable()) return;
    const keys = setsOrKeys.map(videoKey).filter(mine);
    for (const key of keys) {
        known.delete(key);
        processing.delete(key);
    }
    if (!keys.length) return;
    try {
        await call("remove", { keys });
    } catch (e) { /* left on the phone; the tidy-up finds it later */ }
}

// This account's videos as the phone has them: [{ key, bytes, processing? }].
export async function mySetVideos() {
    if (!setVideosAvailable() || !(await ensureVideoAccount())) return [];
    const { videos } = await call("list");
    return (videos || []).filter(v => mine(String(v.key)));
}

/* Another phone's video, from the backup (url: its download link), kept
   under the key. onProgress(fraction 0–1) as it comes. → true if kept. */
export async function downloadSetVideo(setOrKey, url, onProgress) {
    const key = videoKey(setOrKey);
    if (!setVideosAvailable() || !mine(key)) return false;
    if (onProgress) {
        listenForDownloads();
        downloadProgressFor.set(key, onProgress);
    }
    try {
        const { saved } = await call("download", { key, url });
        if (saved) known.add(key);
        return !!saved;
    } catch (e) {
        return false;
    } finally {
        downloadProgressFor.delete(key);
    }
}

const downloadProgressFor = new Map();
let listeningDownloads = false;

function listenForDownloads() {
    if (listeningDownloads || typeof window.Capacitor.addListener !== "function") return;
    listeningDownloads = true;
    try {
        window.Capacitor.addListener(PLUGIN, "downloadProgress", function(data) {
            const fn = data && downloadProgressFor.get(data.key);
            if (fn) fn(Math.min(1, Math.max(0, Number(data.fraction) || 0)));
        });
    } catch (e) { /* no progress shown: it still downloads */ }
}

// This account's video keys, read from the phone again.
export async function mySetVideoKeys() {
    if (!setVideosAvailable()) return [];
    await loadSetVideos(true);
    return [...known].filter(mine);
}

// Deletes every video of this account (Delete account, Settings' Delete
// all). → how many there were.
export async function deleteAllMySetVideos() {
    const keys = await mySetVideoKeys();
    await deleteSetVideos(keys);
    return keys.length;
}

// ---- The tidy-up ----

let tidying = null;
let tidyAgain = false;

/* Deletes this account's videos whose sets are gone (the server is asked
   which still exist: POST /sets/existing), and its draft videos when no
   workout is in progress here (no row can be waiting for them). Any
   failure (offline, the phone's list unreadable, the account unknown)
   deletes nothing. A call while one runs runs once more afterwards.
   → { deleted } or null if it couldn't run. Never throws. */
export function tidySetVideos() {
    if (!setVideosAvailable()) return Promise.resolve(null);
    if (tidying) {
        tidyAgain = true;
        return tidying;
    }
    tidying = tidyOnce().finally(function() {
        tidying = null;
        if (tidyAgain) {
            tidyAgain = false;
            tidySetVideos();
        }
    });
    return tidying;
}

async function tidyOnce() {
    try {
        if (!(await ensureVideoAccount())) return null;
        const { videos } = await call("list");
        const keys = (videos || []).map(v => String(v.key)).filter(mine);
        const ids = keys.map(setIdOfKey).filter(id => id !== null);
        const alive = new Set();
        for (let i = 0; i < ids.length; i += EXISTING_SET_IDS_MAX) {
            for (const id of await existingSetIds(ids.slice(i, i + EXISTING_SET_IDS_MAX))) alive.add(id);
        }
        const draftsGo = getStartedWorkoutId() === null;
        const gone = keys.filter(function(key) {
            if (isDraftVideoKey(key)) return draftsGo;
            const id = setIdOfKey(key);
            return id !== null && !alive.has(id);
        });
        await deleteSetVideos(gone);
        writeText(KEYS.videoTidiedOn, todayIso());
        return { deleted: gone.length };
    } catch (e) {
        return null;
    }
}

// The tidy-up, if it hasn't run today (app start, back to the app).
export function tidySetVideosDaily() {
    if (!setVideosAvailable() || readText(KEYS.videoTidiedOn) === todayIso()) return Promise.resolve(null);
    return tidySetVideos();
}

// For Settings: this account's { count, totalBytes, processing }.
export async function setVideoStorage() {
    if (!setVideosAvailable()) return { count: 0, totalBytes: 0, processing: 0 };
    try {
        await ensureVideoAccount();
        const { videos } = await call("list");
        const own = (videos || []).filter(v => mine(String(v.key)));
        return {
            count: own.length,
            totalBytes: own.reduce((n, v) => n + (v.bytes || 0), 0),
            processing: own.filter(v => v.processing).length
        };
    } catch (e) {
        return { count: 0, totalBytes: 0, processing: 0 };
    }
}

// Apple's camera and microphone questions (those not asked yet), for
// Settings › Permissions. → { camera, microphone, photos } as videoPermissions.
export async function askVideoPermissions() {
    return permissionCall("askAccess");
}

// Apple's Photos question (if not asked yet): with it, a chosen video opens
// at once, read where it is in Photos rather than copied out first.
export async function askPhotoPermission() {
    return permissionCall("askPhotos");
}

/* { camera, microphone, photos }: "granted", "denied" or "prompt" (photos
   "granted" includes Limited Access; undefined from a build before it);
   null in a browser or a build without the plugin. */
export async function videoPermissions() {
    return permissionCall("status");
}

async function permissionCall(method) {
    if (!setVideosAvailable()) return null;
    try {
        const { camera, microphone, photos } = await call(method);
        return { camera, microphone, photos };
    } catch (e) {
        return null;
    }
}
