/* Last time's videos on the live workout (iPhone app): each set row can
   play the newest video filmed at its position (set 2 plays the last
   set 2 that was filmed), even when last time wasn't filmed, until a newer
   one is. Like the "last time" hints: from this workout's history, or any
   workout's for an exercise never done in this one (the server's rule,
   POST /workouts/{id}/last-videos, LastTimeService.findLastVideos).

   The phone knows which sets have a video (on it or backed up), the
   server where each set stood in its session: loadLastVideos sends the
   first's set ids and keeps the answer on each exercise
   (exercise.lastVideos: [{ setId, side, position, date }]); rows look up
   theirs with lastVideoAt and redraw when told (onLastVideos). In a
   browser, offline or with no videos, there are none and nothing is asked. */
import { fetchLastVideos, LAST_VIDEOS_MAX_SET_IDS } from "../api.js";
import { setVideosAvailable, loadSetVideos, videoSetIds } from "./setVideo.js";
import { loadBackedUp } from "./setVideoBackup.js";

const listeners = new Set();

// fn() once last time's videos are known. → a function that stops telling.
export function onLastVideos(fn) {
    listeners.add(fn);
    return function() { listeners.delete(fn); };
}

/* exercises: the live workout's (each gets lastVideos); beforeSessionId:
   the session being resumed, or null. Never throws. */
export async function loadLastVideos(workoutId, exercises, beforeSessionId) {
    if (!setVideosAvailable() || exercises.length === 0) return;
    try {
        const [, backed] = await Promise.all([loadSetVideos(), loadBackedUp()]);
        const ids = new Set(videoSetIds());
        for (const id of (backed ? backed.keys() : [])) ids.add(Number(id));
        if (ids.size === 0) return;
        // The newest sets (highest ids) when there are more than the server takes.
        const setIds = [...ids].sort((a, b) => b - a).slice(0, LAST_VIDEOS_MAX_SET_IDS);
        const { videos } = await fetchLastVideos(workoutId, {
            exerciseIds: exercises.map(e => e.id), setIds, beforeSessionId: beforeSessionId ?? null
        });
        for (const exercise of exercises) exercise.lastVideos = (videos && videos[exercise.id]) || [];
    } catch (e) {
        return;
    }
    for (const fn of [...listeners]) {
        try { fn(); } catch (e) { /* one row's trouble */ }
    }
}

/* The last video at a position: set n (side null) or, for an exercise
   done one side at a time, side "LEFT"/"RIGHT" and its n. → { setId,
   date } or null. */
export function lastVideoAt(exercise, side, position) {
    const list = exercise && exercise.lastVideos;
    if (!list || !position) return null;
    return list.find(v => v.position === position && (v.side || null) === (side || null)) || null;
}
