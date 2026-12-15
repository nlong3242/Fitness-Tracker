import { clearNavGuard } from "../components/bottomNav.js";
import { setRoute } from "../utils/routes.js";
import { stepsAsked, askForSteps } from "../utils/health.js";
import { isNative } from "../utils/native.js";
import { remindersStatus, askForReminders, openAppSettings } from "../utils/reminders.js";
import { focusStatus, authorizeFocus } from "../utils/focus.js";
import { videoPermissions, askVideoPermissions, askPhotoPermission } from "../utils/setVideo.js";
import { ICON } from "./login.js";
import { KEYS, readFlag, writeFlag } from "../utils/storage.js";
import { backLinkHtml } from "../components/backLink.js";

/* The iPhone's permissions, in one place: Steps (Apple Health),
   Notifications (rest over, apps unblocked, a workout about to end),
   Screen Time (Block apps), Camera & microphone (set videos: on only
   with both; either refused is Off) and Photos (a set's video chosen
   from Photos opens at once; Limited Access counts as on). Asked together the first time the iPhone app
   opens (showPermissionsIntro, once), and kept in Settings › Permissions,
   where one not given can be allowed later.

   iOS asks each only once: after that, one refused is turned on in the
   app's page in iPhone Settings (Open Settings). Health never says whether
   steps were refused, so once asked, Steps says "Asked" and points there.
   Only those this phone can give are listed (a build without the plugin,
   or iOS 15, leaves its row out); in a browser there are none. */

const INTRO_KEY = KEYS.permissionsIntroSeen;

// Line icons for the first-launch page (24×24, stroked in the text colour).
const ICONS = {
    // Two shoe prints, one a step ahead: each a sole and a heel.
    steps: `<g class="perm-fill">
        <g transform="translate(7 11.6) rotate(-8) scale(1.15)"><path d="M0 -4.2c2 0 3.2 1.6 3.2 3.8 0 2.2-1 3.9-2.4 4.4H-0.8c-1.4-0.5-2.4-2.2-2.4-4.4 0-2.2 1.2-3.8 3.2-3.8z"/><rect x="-1.7" y="5.4" width="3.4" height="3.8" rx="1.7"/></g>
        <g transform="translate(17 5.4) rotate(8) scale(1.15)"><path d="M0 -4.2c2 0 3.2 1.6 3.2 3.8 0 2.2-1 3.9-2.4 4.4H-0.8c-1.4-0.5-2.4-2.2-2.4-4.4 0-2.2 1.2-3.8 3.2-3.8z"/><rect x="-1.7" y="5.4" width="3.4" height="3.8" rx="1.7"/></g>
    </g>`,
    notify: `<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>`,
    // A phone with a padlock on its screen: a round shackle over a solid
    // body with a keyhole.
    focus: `<rect x="4.5" y="2" width="15" height="20" rx="3"/>
        <path class="perm-thin" d="M9.6 12V9.8a2.4 2.4 0 0 1 4.8 0V12"/>
        <rect class="perm-fill" x="8" y="11.6" width="8" height="6.2" rx="1.3"/>
        <circle class="perm-hole" cx="12" cy="14.7" r="1"/>`,
    // A video camera.
    camera: `<rect x="2" y="6" width="14" height="12" rx="3"/><path d="M16 10.5l6-3.5v10l-6-3.5z"/>`,
    // A picture: a frame with a sun and a hill.
    photos: `<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9.5" r="1.8"/><path d="M3.5 18l5.5-5.5 4 4 2.5-2.5 5 5"/>`
};

const TICK = `<svg class="perm-tick" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7l3 3 7-7"/></svg>`;
const CHEVRON = `<span class="home-chevron" aria-hidden="true">&#8250;</span>`;

const PERMISSIONS = [
    { key: "steps", label: "Steps", why: "Your daily steps from Apple Health, read only." },
    { key: "notify", label: "Notifications", why: "Rest's over, apps unblocked, and before an idle workout ends itself." },
    { key: "focus", label: "Screen Time", why: "Blocks other apps during a workout, if you turn on Block apps." },
    { key: "camera", label: "Camera & microphone", why: "Videos of your sets, kept on this phone." },
    { key: "photos", label: "Photos", why: "A set's video chosen from Photos opens at once." }
];

// Camera & microphone as one: on with both, denied if either was refused.
function cameraState(v) {
    if (v === null) return null;
    if (v.camera === "denied" || v.microphone === "denied") return "denied";
    return v.camera === "granted" && v.microphone === "granted" ? "on" : "off";
}

/* [{ key, label, why, state }] for those this phone has; state: "on",
   "off" (not asked), "denied", or "asked" (steps: asked, answer unknown). */
async function permissionStates() {
    if (!isNative()) return [];
    const [notify, focus, video] = await Promise.all([remindersStatus(), focusStatus(), videoPermissions()]);
    const states = {
        steps: stepsAsked() ? "asked" : "off",
        notify: notify === null ? null : notify === "granted" ? "on" : notify === "denied" ? "denied" : "off",
        focus: focus === null ? null : focus.authorized ? "on" : focus.denied ? "denied" : "off",
        camera: cameraState(video),
        photos: !video || !video.photos ? null : video.photos === "granted" ? "on" : video.photos === "denied" ? "denied" : "off"
    };
    return PERMISSIONS.filter(p => states[p.key] !== null).map(p => ({ ...p, state: states[p.key] }));
}

// Apple's question for one not asked yet.
async function ask(key) {
    if (key === "steps") await askForSteps();
    else if (key === "notify") await askForReminders();
    else if (key === "focus") await authorizeFocus();
    else if (key === "camera") await askVideoPermissions();
    else if (key === "photos") await askPhotoPermission();
}

/* A Settings row: the whole row is the button (Allow: Apple's question;
   Off or Settings: iPhone Settings), its state on the right. One that's on
   is just a row. With icons on the first-launch page. */
function rowHtml(p, icons) {
    let sub = p.why;
    if (p.state === "denied") sub = "Turned off. Tap to open iPhone Settings.";
    if (p.state === "asked") sub = "Change it in iPhone Settings › Health.";
    const icon = icons
        ? `<span class="perm-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${ICONS[p.key]}</svg></span>`
        : "";
    const text = `
            ${icon}
            <span class="settings-row-text">
                <span class="settings-row-label">${p.label}</span>
                <span class="settings-row-sub">${sub}</span>
            </span>`;
    if (p.state === "on") {
        return `<div class="settings-row perm-row" data-key="${p.key}">${text}
            <span class="perm-state on">${TICK}On</span></div>`;
    }
    const what = p.state === "off" ? `data-ask="${p.key}"` : `data-settings="${p.key}"`;
    const state = p.state === "off" ? `<span class="perm-state allow">Allow</span>`
        : p.state === "denied" ? `<span class="perm-state">Off</span>` : `<span class="perm-state">Settings</span>`;
    return `<button type="button" class="settings-row perm-row" data-key="${p.key}" ${what}>${text}
            ${state}${CHEVRON}</button>`;
}

/* The rows into `list`, wired; redrawn after each answer and when the app
   comes back from iPhone Settings. Resolves the states drawn. */
async function drawList(list, icons = false) {
    const states = await permissionStates();
    if (!list.isConnected) return states;
    list.innerHTML = states.map(p => rowHtml(p, icons)).join("");
    list.querySelectorAll("[data-ask]").forEach(btn => {
        btn.onclick = async function() {
            btn.disabled = true;
            await ask(btn.dataset.ask);
            await drawList(list, icons);
        };
    });
    list.querySelectorAll("[data-settings]").forEach(btn => {
        btn.onclick = function() { openAppSettings(); };
    });
    return states;
}

function redrawOnReturn(list, icons = false) {
    const onVisible = function() {
        if (!list.isConnected) {
            document.removeEventListener("visibilitychange", onVisible);
            return;
        }
        if (document.visibilityState === "visible") drawList(list, icons);
    };
    document.addEventListener("visibilitychange", onVisible);
}

function introSeen() {
    return readFlag(INTRO_KEY, true);   // no storage: don't show it every start
}

/* First launch of the iPhone app (once): the permissions it uses, with
   Allow all (each of Apple's questions in turn) or Not now. Over the app,
   like the sign-up steps; not while those are up (they call it when done). */
export async function showPermissionsIntro() {
    if (!isNative() || introSeen() || document.getElementById("permissions-screen")) return;
    const states = await permissionStates();
    if (states.length === 0 || document.getElementById("setup-screen")) return;
    writeFlag(INTRO_KEY, true);   // refused: shown again next start

    const screen = document.createElement("div");
    screen.className = "auth-screen onb-screen onb-setup";
    screen.id = "permissions-screen";
    screen.innerHTML = `
        <div class="onb-page onb-in">
            <div class="onb-middle">
                <div class="onb-icon small"><img src="${ICON}" alt=""></div>
                <h1 class="onb-slide-title">A few permissions</h1>
                <p class="onb-slide-text">Tsu2Track works without them. Change them any time in Settings › Permissions.</p>
                <div class="settings-card perm-list" id="perm-intro-list"></div>
            </div>
            <div class="onb-bottom">
                <button type="button" class="big-btn onb-main" id="perm-allow-all">Allow all</button>
                <p class="onb-switch"><button type="button" class="onb-link muted" id="perm-not-now">Not now</button></p>
            </div>
        </div>`;
    document.body.appendChild(screen);
    const list = screen.querySelector("#perm-intro-list");
    await drawList(list, true);
    redrawOnReturn(list, true);

    const allowAll = screen.querySelector("#perm-allow-all");
    allowAll.onclick = async function() {
        allowAll.disabled = true;
        // One of Apple's questions at a time.
        for (const p of await permissionStates()) {
            if (p.state === "off") await ask(p.key);
        }
        screen.remove();
    };
    screen.querySelector("#perm-not-now").onclick = function() { screen.remove(); };
}

// Settings › Permissions.
export async function renderPermissionsPage() {
    clearNavGuard();
    setRoute("#/settings/permissions");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top task-flow">
            ${backLinkHtml("perm-back-btn", "Settings")}
        </div>
        <h2 class="page-title">Permissions</h2>
        <div class="settings-card perm-list" id="perm-list"></div>
        <p class="settings-hint" id="perm-hint">iPhone asks each one only once. Turned one off? Tap it to turn it back on in iPhone Settings.</p>
    `;
    document.getElementById("perm-back-btn").onclick = async function() {
        const { renderSettingsPage } = await import("./settings.js");
        renderSettingsPage();
    };
    const list = document.getElementById("perm-list");
    const states = await drawList(list);
    if (states.length === 0 && list.isConnected) {
        list.innerHTML = `<span class="rest-settings-status error">Permissions are for the iPhone app.</span>`;
    }
    redrawOnReturn(list);
}
