/* "Adding video… 45%" with a bar, a banner at the top of the screen
   while a video chosen from Photos comes over to the app, or one is
   downloaded from the backup ("Downloading video…"; components/
   setRowVideo.js, filmedSets.js). The page stays usable under it.
   showVideoProgress(label) → { set(fraction 0–1), close() }. */
import { fetchSetVideo } from "../utils/setVideoBackup.js";

export function showVideoProgress(label = "Adding video…") {
    const box = document.createElement("div");
    box.className = "video-progress";
    box.id = "video-progress";
    box.setAttribute("role", "progressbar");
    box.setAttribute("aria-valuemin", "0");
    box.setAttribute("aria-valuemax", "100");
    box.innerHTML = `
        <span class="video-progress-text"><span class="video-progress-label"></span> <span class="video-progress-pct">0%</span></span>
        <span class="video-progress-track"><span class="video-progress-fill"></span></span>`;
    box.querySelector(".video-progress-label").textContent = label;
    document.body.appendChild(box);
    const pct = box.querySelector(".video-progress-pct");
    const fill = box.querySelector(".video-progress-fill");
    return {
        set(fraction) {
            const n = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
            pct.textContent = `${n}%`;
            fill.style.width = `${n}%`;
            box.setAttribute("aria-valuenow", String(n));
        },
        close() {
            box.remove();
        }
    };
}

/* fetchSetVideo with "Downloading video…" over the page while it comes
   (the bar shows once the first progress does). → true if the video is on
   this phone now; the caller says why if not. */
export async function fetchWithBar(setOrKey) {
    let bar = null;
    try {
        return await fetchSetVideo(setOrKey, function(fraction) {
            if (!bar) bar = showVideoProgress("Downloading video…");
            bar.set(fraction);
        });
    } finally {
        if (bar) bar.close();
    }
}
