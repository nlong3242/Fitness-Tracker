import { clearNavGuard } from "../components/bottomNav.js";
import { setRoute } from "../router.js";
import { showConfirmModal } from "../components/modals.js";
import { backLinkHtml } from "../components/backLink.js";
import { setVideosAvailable, setVideoStorage, deleteAllMySetVideos } from "../utils/setVideo.js";
import {
    backupStorage, backupAvailable, backupSettings, setBackupOn, setBackupWifiOnly, loadBackedUp
} from "../utils/setVideoBackup.js";
import { formatBytes } from "../utils/format.js";

/* Settings › Set videos (iPhone app): how many videos of sets this
   account keeps on this phone and the space they take, and Delete all
   (asked first; this phone's only). Only this account's: another
   account's videos on the same phone are never shown or counted
   (utils/setVideo.js). Backup (utils/setVideoBackup.js), when the server
   offers it: its switch, Wi-Fi only (on by default), and what's backed up
   ("3 videos · 120 MB of 3 GB", how many are uploading, how many stay
   here as over 2:00). The note says where they live. */

// "3 videos · 120 MB of 3 GB · 1 uploading · 1 over 2:00 stays on this phone".
export function backupSummary({ count, totalBytes, capBytes, uploading = 0, phoneOnly = 0 }) {
    const parts = [count ? `${count} ${count === 1 ? "video" : "videos"} · ${formatBytes(totalBytes)} of ${formatBytes(capBytes).replace(".0 ", " ")}` : "None yet"];
    if (uploading) parts.push(`${uploading} uploading`);
    if (phoneOnly) parts.push(`${phoneOnly} over 2:00 ${phoneOnly === 1 ? "stays" : "stay"} on this phone`);
    return parts.join(" · ");
}

const HINT_PHONE = "Set videos are kept in Tsu2Track on this phone only, never uploaded. A video goes when its set is deleted, and all of them if you delete the app. To keep one, open its set's ⋮, then Share video › Save Video puts it in Photos.";
const HINT_BACKUP = "Set videos are kept in Tsu2Track on this phone. With backup on, a copy is kept on Tsu2Track's server too, so your other phones can download them: up to 3 GB, the oldest going first past that. A video over 2 minutes stays on this phone. A video goes when its set is deleted. To keep one in Photos, open its set's ⋮, then Share video › Save Video.";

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
        <div class="settings-card settings-panel" id="videos-backup-card" hidden>
            <div class="settings-switch-row">
                <span class="settings-row-text">
                    <span class="settings-row-label" id="videos-backup-label">Back up set videos</span>
                    <span class="settings-row-sub">So your other phones can see them</span>
                </span>
                <button type="button" class="settings-switch" id="videos-backup-switch" role="switch"
                        aria-checked="false" aria-labelledby="videos-backup-label">
                    <span class="settings-switch-knob"></span>
                </button>
            </div>
            <div class="settings-switch-row" id="videos-wifi-row" hidden>
                <span class="settings-row-text">
                    <span class="settings-row-label" id="videos-wifi-label">Wi-Fi only</span>
                    <span class="settings-row-sub">Off: mobile data too</span>
                </span>
                <button type="button" class="settings-switch" id="videos-wifi-switch" role="switch"
                        aria-checked="true" aria-labelledby="videos-wifi-label">
                    <span class="settings-switch-knob"></span>
                </button>
            </div>
            <span class="rest-settings-status" id="videos-backup-sub" role="status"></span>
        </div>
        <div class="settings-card settings-actions" id="videos-delete-card" hidden>
            <button type="button" class="settings-row danger" id="videos-delete-btn">
                <span class="settings-row-text">
                    <span class="settings-row-label">Delete all set videos</span>
                </span>
            </button>
        </div>
        <p class="settings-hint" id="videos-hint">${HINT_PHONE}</p>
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
    showBackup();

    const deleteBtn = document.getElementById("videos-delete-btn");
    deleteBtn.onclick = async function() {
        const n = storage.count;
        const sure = await showConfirmModal(
            `Delete ${n === 1 ? "your set video" : `all ${n} of your set videos`} from this phone? Any you saved to Photos stay there${backupSettings().on ? ", and backed-up ones stay backed up" : ""}.`, "Delete all");
        if (!sure) return;
        deleteBtn.disabled = true;
        await deleteAllMySetVideos();
        storage = await setVideoStorage();
        deleteBtn.disabled = false;
        draw();
    };
}

// The backup card, once the server has said it offers backup.
async function showBackup() {
    await loadBackedUp(true);
    const card = document.getElementById("videos-backup-card");
    if (!card || !backupAvailable()) return;
    card.hidden = false;
    document.getElementById("videos-hint").textContent = HINT_BACKUP;
    const onSwitch = document.getElementById("videos-backup-switch");
    const wifiSwitch = document.getElementById("videos-wifi-switch");
    const sub = document.getElementById("videos-backup-sub");
    function draw() {
        const settings = backupSettings();
        onSwitch.setAttribute("aria-checked", String(settings.on));
        wifiSwitch.setAttribute("aria-checked", String(settings.wifiOnly));
        document.getElementById("videos-wifi-row").hidden = !settings.on;
    }
    async function figures() {
        const backup = await backupStorage();
        if (sub.isConnected) sub.textContent = backupSummary(backup);
    }
    onSwitch.onclick = async function() {
        await setBackupOn(!backupSettings().on);
        draw();
        // A moment for the uploads to start, then the figures.
        await figures();
        setTimeout(figures, 1500);
    };
    wifiSwitch.onclick = async function() {
        await setBackupWifiOnly(!backupSettings().wifiOnly);
        draw();
    };
    draw();
    await figures();
}
