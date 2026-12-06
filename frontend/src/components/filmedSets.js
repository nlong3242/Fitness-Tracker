import { setVideosAvailable, loadSetVideos, hasSetVideo, playSetVideo, setVideoProcessing } from "../utils/setVideo.js";

/* An exercise's History (components/exerciseHistory.js), iPhone app only:
   a set's chip carries data-set-id and gets .has-video when the set has a
   video (a camera at its end: styles/components/set-row-video.css); a tap
   on it plays the video full screen instead of opening the session. One
   still being made (.video-processing) pulses, and a tap does nothing yet.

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
            if (!setVideoProcessing(Number(el.dataset.setId))) playSetVideo(Number(el.dataset.setId));
        }, true);
    }
    return loadSetVideos().then(function() {
        for (const el of container.querySelectorAll("[data-set-id]")) {
            const filmed = hasSetVideo(Number(el.dataset.setId));
            el.classList.toggle("has-video", filmed);
            el.classList.toggle("video-processing", filmed && setVideoProcessing(Number(el.dataset.setId)));
            if (filmed) el.setAttribute("title", "Play this set's video");
            else el.removeAttribute("title");
        }
    });
}
