import { clearNavGuard } from "../components/bottomNav.js";
import { setRoute } from "../router.js";
import { healthAvailable, stepsAsked, askForSteps } from "../utils/health.js";
import { remindersStatus, askForReminders, openAppSettings } from "../utils/reminders.js";
import { focusStatus, authorizeFocus } from "../utils/focus.js";
import { ICON } from "./login.js";

/* The iPhone's permissions, in one place: Steps (Apple Health),
   Notifications (rest over, apps unblocked, a workout about to end) and
   Screen Time (Block apps). Asked together the first time the iPhone app
   opens (showPermissionsIntro, once), and kept in Settings › Permissions,
   where one not given can be allowed later.

   iOS asks each only once: after that, one refused is turned on in the
   app's page in iPhone Settings (Open Settings). Health never says whether
   steps were refused, so once asked, Steps says "Asked" and points there.
   Only those this phone can give are listed (a build without the plugin,
   or iOS 15, leaves its row out); in a browser there are none. */

const INTRO_KEY = "fitness.permissionsIntroSeen";

// Line icons for the first-launch page (24×24, stroked in the text colour).
const ICONS = {
    steps: `<path d="M8 3c-2 0-3 3-3 6s1 4 3 4 3-2 3-5-1-5-3-5zM16 9c-2 0-3 2-3 5s1 5 3 5 3-1 3-4-1-6-3-6z"/>`,
    notify: `<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>`,
    focus: `<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 11h4v5h-4zM11 11V9a1 1 0 0 1 2 0v2"/>`
};

const TICK = `<svg class="perm-tick" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7l3 3 7-7"/></svg>`;
const CHEVRON = `<span class="home-chevron" aria-hidden="true">&#8250;</span>`;

const PERMISSIONS = [
    { key: "steps", label: "Steps", why: "Your daily steps from Apple Health, read only." },
    { key: "notify", label: "Notifications", why: "Rest's over, apps unblocked, and before an idle workout ends itself." },
    { key: "focus", label: "Screen Time", why: "Blocks other apps during a workout, if you turn on Block apps." }
];

/* [{ key, label, why, state }] for those this phone has; state: "on",
   "off" (not asked), "denied", or "asked" (steps: asked, answer unknown). */
export async function permissionStates() {
    if (!healthAvailable()) return [];
    const [notify, focus] = await Promise.all([remindersStatus(), focusStatus()]);
    const states = {
        steps: stepsAsked() ? "asked" : "off",
        notify: notify === null ? null : notify === "granted" ? "on" : notify === "denied" ? "denied" : "off",
        focus: focus === null ? null : focus.authorized ? "on" : focus.denied ? "denied" : "off"
    };
    return PERMISSIONS.filter(p => states[p.key] !== null).map(p => ({ ...p, state: states[p.key] }));
}

// Apple's question for one not asked yet.
async function ask(key) {
    if (key === "steps") await askForSteps();
    else if (key === "notify") await askForReminders();
    else if (key === "focus") await authorizeFocus();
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
    try {
        return localStorage.getItem(INTRO_KEY) === "1";
    } catch (e) {
        return true;   // no storage: don't show it every start
    }
}

/* First launch of the iPhone app (once): the permissions it uses, with
   Allow all (each of Apple's questions in turn) or Not now. Over the app,
   like the sign-up steps; not while those are up (they call it when done). */
export async function showPermissionsIntro() {
    if (!healthAvailable() || introSeen() || document.getElementById("permissions-screen")) return;
    const states = await permissionStates();
    if (states.length === 0 || document.getElementById("setup-screen")) return;
    try { localStorage.setItem(INTRO_KEY, "1"); } catch (e) { /* shown again next start */ }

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
            <button type="button" class="back-link" id="perm-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Settings</button>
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
