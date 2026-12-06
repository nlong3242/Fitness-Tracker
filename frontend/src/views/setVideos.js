import { clearNavGuard } from "../components/bottomNav.js";
import { setRoute } from "../router.js";
import { showConfirmModal } from "../components/modals.js";
import { backLinkHtml } from "../components/backLink.js";
import { setVideosAvailable, setVideoStorage, deleteAllMySetVideos } from "../utils/setVideo.js";
import { formatBytes } from "../utils/format.js";

/* Settings › Set videos (iPhone app): how many videos of sets this
   account keeps on this phone and the space they take, and Delete all
   (asked first). Only this account's: another account's videos on the
   same phone are never shown or counted (utils/setVideo.js). The note
   says where they live: on this phone only, gone with the app unless
   saved to Photos (a set's ⋮ › Share video › Save Video). */

// "12 videos · 1.2 GB", "· 1 being made" while any are, or "None yet";
// Settings' row says the same.
export function setVideosSummary({ count, totalBytes, processing = 0 }) {
    if (!count) return "None yet";
    const parts = [`${count} ${count === 1 ? "video" : "videos"}`];
    // Only those being made: no size yet to show.
    if (totalBytes > 0 || processing < count) parts.push(formatBytes(totalBytes));
    if (processing) parts.push(`${processing} being made`);
    return parts.join(" · ");
}

export async function renderSetVideosPage() {
    clearNavGuard();
    setRoute("#/settings/videos");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top task-flow">
            ${backLinkHtml("videos-back-btn", "Settings")}
        </div>
        <h2 class="page-title">Set videos</h2>
        <div class="settings-card settings-actions">
            <div class="settings-row" id="videos-storage">
                <span class="settings-row-text">
                    <span class="settings-row-label">On this phone</span>
                    <span class="settings-row-sub" id="videos-storage-sub">…</span>
                </span>
            </div>
        </div>
        <div class="settings-card settings-actions" id="videos-delete-card" hidden>
            <button type="button" class="settings-row danger" id="videos-delete-btn">
                <span class="settings-row-text">
                    <span class="settings-row-label">Delete all set videos</span>
                </span>
            </button>
        </div>
        <p class="settings-hint">Set videos are kept in Tsu2Track on this phone only, never uploaded. A video goes when its set is deleted, and all of them if you delete the app. To keep one, open its set's ⋮, then Share video › Save Video puts it in Photos.</p>
    `;
    document.getElementById("videos-back-btn").onclick = async function() {
        const { renderSettingsPage } = await import("./settings.js");
        renderSettingsPage();
    };
    const sub = document.getElementById("videos-storage-sub");
    if (!setVideosAvailable()) {
        sub.textContent = "Set videos are for the iPhone app.";
        return;
    }
    let storage = await setVideoStorage();
    const draw = function() {
        if (!sub.isConnected) return;
        sub.textContent = setVideosSummary(storage);
        document.getElementById("videos-delete-card").hidden = !storage.count;
    };
    draw();

    const deleteBtn = document.getElementById("videos-delete-btn");
    deleteBtn.onclick = async function() {
        const n = storage.count;
        const sure = await showConfirmModal(
            `Delete ${n === 1 ? "your set video" : `all ${n} of your set videos`}? Any you saved to Photos stay there.`, "Delete all");
        if (!sure) return;
        deleteBtn.disabled = true;
        await deleteAllMySetVideos();
        storage = await setVideoStorage();
        deleteBtn.disabled = false;
        draw();
    };
}
