/* "Adding video… 45%" with a bar, a banner at the top of the screen
   while a video chosen from Photos comes over to the app
   (components/setRowVideo.js). The page stays usable under it.
   showVideoProgress() → { set(fraction 0–1), close() }. */
export function showVideoProgress() {
    const box = document.createElement("div");
    box.className = "video-progress";
    box.id = "video-progress";
    box.setAttribute("role", "progressbar");
    box.setAttribute("aria-valuemin", "0");
    box.setAttribute("aria-valuemax", "100");
    box.innerHTML = `
        <span class="video-progress-text">Adding video… <span class="video-progress-pct">0%</span></span>
        <span class="video-progress-track"><span class="video-progress-fill"></span></span>`;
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
