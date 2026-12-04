/* Videos of sets, in the iPhone app only: the SetVideo plugin
   (mobile/ios/App/App/SetVideo.swift) keeps each one as a file on the
   phone. The server never knows about them.

   A video is kept under a key: a saved set's id ("123"), or a draft key
   (draftVideoKey()) for a row filmed before its numbers are saved, moved
   to the set's id by attachDraftVideo() once it saves.

   In a browser setVideosAvailable() is false: the callers hide the video
   items, and every function here answers as if there were no videos
   (nothing is called). hasSetVideo() answers from a list kept in memory,
   filled by loadSetVideos() and kept up to date by the calls below, so
   rows can be drawn without waiting on the phone. */

import { isNative, nativeCall } from "./native.js";

const PLUGIN = "SetVideo";

function call(method, options) {
    return nativeCall(PLUGIN, method, options);
}

// Keys that have a video, as far as this page knows.
const known = new Set();
let loaded = null;
// Whether the phone's list has been read at least once (until then, a key
// not in `known` may still have a video).
let listed = false;

export function setVideosListed() {
    return listed || !setVideosAvailable();
}

export function setVideosAvailable() {
    return isNative();
}

// A set's key; a draft key stays as it is.
export function videoKey(setOrKey) {
    if (setOrKey && typeof setOrKey === "object") return String(setOrKey.id);
    return String(setOrKey);
}

// A key for a row with no set yet. Only letters, digits and "-" (the
// plugin refuses anything else).
export function draftVideoKey() {
    const random = (globalThis.crypto && crypto.randomUUID)
        ? crypto.randomUUID().replace(/-/g, "")
        : Math.random().toString(36).slice(2) + Date.now().toString(36);
    return "draft-" + random;
}

// Fills the in-memory list once (again with force). Never throws: a
// failure leaves the list as it was.
export function loadSetVideos(force) {
    if (!setVideosAvailable()) return Promise.resolve(known);
    if (loaded && !force) return loaded;
    loaded = call("list").then(function(result) {
        known.clear();
        for (const v of (result && result.videos) || []) known.add(String(v.key));
        listed = true;
        return known;
    }).catch(function() {
        loaded = null;
        return known;
    });
    return loaded;
}

export function hasSetVideo(setOrKey) {
    return known.has(videoKey(setOrKey));
}

/* Apple's camera screen, then the video kept under the key.
   → { saved, reason }: reason "cancelled", "denied" (camera refused: offer
   openAppSettings, reminders.js), "no-camera", "failed" or "unavailable" (a browser). */
export async function recordSetVideo(setOrKey) {
    return keep(setOrKey, "record");
}

// The photo picker (videos only), the chosen one copied under the key.
export async function chooseSetVideo(setOrKey) {
    return keep(setOrKey, "pick");
}

async function keep(setOrKey, method) {
    if (!setVideosAvailable()) return { saved: false, reason: "unavailable" };
    const key = videoKey(setOrKey);
    try {
        const result = await call(method, { key });
        if (result && result.saved) {
            known.add(key);
            return { saved: true };
        }
        return { saved: false, reason: (result && result.reason) || "failed" };
    } catch (e) {
        return { saved: false, reason: "failed" };
    }
}

// Full screen. → true if it played (false: no video under the key).
export async function playSetVideo(setOrKey) {
    if (!setVideosAvailable()) return false;
    try {
        const { played } = await call("play", { key: videoKey(setOrKey) });
        return !!played;
    } catch (e) {
        return false;
    }
}

// The share sheet ("Save Video" puts it in Photos). → true if shared.
export async function shareSetVideo(setOrKey) {
    if (!setVideosAvailable()) return false;
    try {
        const { completed } = await call("share", { key: videoKey(setOrKey) });
        return !!completed;
    } catch (e) {
        return false;
    }
}

// Moves a video to another key (replacing any video there). → true if
// there was one to move; false without asking the phone if this page
// knows of none under fromKey.
export async function moveSetVideo(fromKey, toKey) {
    const from = videoKey(fromKey), to = videoKey(toKey);
    if (!setVideosAvailable() || !known.has(from)) return false;
    if (from === to) return true;
    try {
        const { renamed } = await call("rename", { from, to });
        known.delete(from);
        if (renamed) known.add(to);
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

export function isDraftVideoKey(key) {
    return typeof key === "string" && key.startsWith("draft-");
}

// Deletes the videos of these sets or keys (those with none are skipped).
// Never throws: a set is deleted whether or not its video could be.
export async function deleteSetVideos(setsOrKeys) {
    if (!setVideosAvailable()) return;
    const keys = setsOrKeys.map(videoKey);
    for (const key of keys) known.delete(key);
    if (!keys.length) return;
    try {
        await call("remove", { keys });
    } catch (e) { /* left on the phone; the tidy-up finds it later */ }
}

// For Settings: { count, totalBytes }.
export async function setVideoStorage() {
    if (!setVideosAvailable()) return { count: 0, totalBytes: 0 };
    try {
        const { videos, totalBytes } = await call("list");
        return { count: (videos || []).length, totalBytes: totalBytes || 0 };
    } catch (e) {
        return { count: 0, totalBytes: 0 };
    }
}

// Every video's key, for the tidy-up and "Delete all".
export async function allSetVideoKeys() {
    if (!setVideosAvailable()) return [];
    await loadSetVideos(true);
    return [...known];
}

// { camera, microphone }: "granted", "denied" or "prompt"; null in a browser
// or a build without the plugin.
export async function videoPermissions() {
    if (!setVideosAvailable()) return null;
    try {
        const { camera, microphone } = await call("status");
        return { camera, microphone };
    } catch (e) {
        return null;
    }
}
