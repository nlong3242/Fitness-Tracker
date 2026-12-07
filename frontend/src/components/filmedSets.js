import { setVideosAvailable, loadSetVideos, hasSetVideo, playSetVideo, setVideoProcessing } from "../utils/setVideo.js";
import { loadBackedUp, backedUpOnly, fetchSetVideo } from "../utils/setVideoBackup.js";
import { showVideoProgress } from "./videoProgress.js";
import { showNoticeModal } from "./modals.js";

/* An exercise's History (components/exerciseHistory.js), iPhone app only:
   a set's chip carries data-set-id and gets .has-video when the set has a
   video (a camera at its end: styles/components/set-row-video.css); a tap
   on it plays the video full screen instead of opening the session. One
   still being made (.video-processing) pulses, and a tap does nothing yet.
   One backed up from another phone only (.video-remote, a hollow camera)
   is downloaded first, with a bar (utils/setVideoBackup.js).

   Call it again after adding sets to the container (History's Load more):
   the new ones are marked, and taps are only wired once. */
export function markFilmedSets(container) {
    if (!setVideosAvailable() || !container) return Promise.resolve();
    if (!container._filmedSets) {
        container._filmedSets = true;
        // Capture: runs before the tap's own handlers below it, and stops them.
        container.addEventListener("click", function(e) {
            const el = e.target.closest(".has-video[data-set-id]");
            if (!el || !container.contains(el)) return;
            e.stopPropagation();
            e.preventDefault();
            const id = Number(el.dataset.setId);
            if (setVideoProcessing(id)) return;
            if (backedUpOnly(id)) downloadAndPlay(el, id);
            else playSetVideo(id);
        }, true);
    }
    return Promise.all([loadSetVideos(), loadBackedUp()]).then(function() {
        for (const el of container.querySelectorAll("[data-set-id]")) {
            const remote = backedUpOnly(Number(el.dataset.setId));
            const filmed = hasSetVideo(Number(el.dataset.setId)) || remote;
            el.classList.toggle("has-video", filmed);
            el.classList.toggle("video-remote", remote);
            el.classList.toggle("video-processing", filmed && setVideoProcessing(Number(el.dataset.setId)));
            if (filmed) el.setAttribute("title", "Play this set's video");
            else el.removeAttribute("title");
        }
    });
}

let downloading = false;

async function downloadAndPlay(el, id) {
    if (downloading) return;
    downloading = true;
    let bar = null;
    try {
        const ok = await fetchSetVideo(id, function(fraction) {
            if (!bar) bar = showVideoProgress("Downloading video…");
            bar.set(fraction);
        });
        if (bar) bar.close();
        bar = null;
        el.classList.toggle("video-remote", backedUpOnly(id));
        if (ok) {
            playSetVideo(id);
        } else {
            el.classList.toggle("has-video", hasSetVideo(id) || backedUpOnly(id));
            await showNoticeModal("This set's video couldn't be downloaded. Check your connection and try again.");
        }
    } finally {
        if (bar) bar.close();
        downloading = false;
    }
}
