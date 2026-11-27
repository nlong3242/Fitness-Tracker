import { clearNavGuard } from "../components/bottomNav.js";
import { setRoute } from "../router.js";
import { fetchProfile, saveProfile } from "../api.js";
import { state } from "../state.js";
import { renderSettingsPage } from "./settings.js";

/* The profile form, used two ways:
   - showProfileSetup(): once, when an account has no profile yet (right
     after sign-up, or an account from before profiles). A full-screen
     layer like the login page, with Save only: the name is required.
   - renderProfilePage(): edit it any time from Settings.
   Only the name is required; the rest can stay blank. */

const MAX_GOAL = 14;   // twice a day; the server checks the same

/* Two cards like Settings: You (name, date of birth, height) and Goal (workouts a
   week, − n +), then a full-width button. Date of Birth shows the date and the age;
   the phone's own date picker lies invisibly over it. */
function formHtml(saveLabel) {
    return `
        <form id="profile-form" novalidate>
            <div class="section-label">You</div>
            <div class="profile-card">
                <label class="profile-row">
                    <span class="profile-label">Name</span>
                    <input id="profile-name" class="profile-input" type="text" maxlength="40" autocomplete="nickname"
                           autocapitalize="words" spellcheck="false" placeholder="Your name">
                </label>
                <label class="profile-row">
                    <span class="profile-label">Date of Birth<span class="profile-optional">Optional</span></span>
                    <span class="profile-input profile-date">
                        <span id="profile-birth-text"></span>
                        <input id="profile-birth" type="date" aria-label="Date of birth">
                    </span>
                </label>
                <label class="profile-row">
                    <span class="profile-label">Height<span class="profile-optional">Optional</span></span>
                    <span class="profile-unit-row">
                        <input id="profile-height" class="profile-input profile-short" type="text" inputmode="numeric"
                               autocomplete="off" maxlength="3" placeholder="–">
                        <span class="profile-unit">cm</span>
                    </span>
                </label>
            </div>
            <div class="section-label">Goal</div>
            <div class="profile-card">
                <div class="profile-row">
                    <span class="profile-label" id="profile-goal-label">Workouts a week<span class="profile-optional">Empty for no goal</span></span>
                    <span class="profile-stepper">
                        <button type="button" class="profile-goal-step" id="profile-goal-minus" aria-label="One fewer">−</button>
                        <input id="profile-goal" type="text" inputmode="numeric" autocomplete="off" maxlength="2"
                               placeholder="–" aria-labelledby="profile-goal-label">
                        <button type="button" class="profile-goal-step" id="profile-goal-plus" aria-label="One more">+</button>
                    </span>
                </div>
            </div>
            <p class="auth-error" id="profile-error" role="alert" hidden></p>
            <button type="submit" class="auth-submit profile-save" id="profile-submit">${saveLabel}</button>
        </form>
    `;
}

// "12 Mar 1998 · 28", or "Pick a date".
function birthText(iso) {
    if (!iso) return `<span class="profile-placeholder">Pick a date</span>`;
    const [y, m, d] = iso.split("-").map(Number);
    const now = new Date();
    let age = now.getFullYear() - y;
    if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
    const date = new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    return age >= 0 ? `${date} · ${age}` : date;
}

function localIso(date) {
    return date.toLocaleDateString("en-CA"); // YYYY-MM-DD, local time
}

// This week's Monday (Monday-start weeks, like Home and the calendar).
function thisMonday() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
}

// Fills the form from `profile` (or leaves it blank) and saves on submit;
// onSaved gets the saved profile.
function wireForm(profile, onSaved) {
    const form = document.getElementById("profile-form");
    const name = document.getElementById("profile-name");
    const birth = document.getElementById("profile-birth");
    const birthShown = document.getElementById("profile-birth-text");
    const height = document.getElementById("profile-height");
    const error = document.getElementById("profile-error");
    const submit = document.getElementById("profile-submit");
    const goal = document.getElementById("profile-goal");
    const minus = document.getElementById("profile-goal-minus");
    const plus = document.getElementById("profile-goal-plus");

    const today = new Date();
    const oldest = new Date(today.getFullYear() - 120, today.getMonth(), today.getDate());
    birth.max = localIso(today);
    birth.min = localIso(oldest);

    // Weekly goal: type it, or step it with − / +. − from 1 empties it (no
    // goal); + from empty starts at 1. Anything typed that isn't a number
    // counts as empty for stepping.
    function goalNumber() {
        const g = goal.value.trim();
        return /^\d+$/.test(g) ? Number(g) : null;
    }
    function updateSteps() {
        const n = goalNumber();
        minus.disabled = n === null;
        plus.disabled = n !== null && n >= MAX_GOAL;
    }
    function setGoal(n) {
        goal.value = n === null ? "" : String(n);
        updateSteps();
    }
    minus.onclick = function() {
        const n = goalNumber();
        if (n !== null) setGoal(n <= 1 ? null : Math.min(n - 1, MAX_GOAL));
    };
    plus.onclick = function() {
        const n = goalNumber();
        setGoal(n === null || n < 1 ? 1 : Math.min(n + 1, MAX_GOAL));
    };
    goal.oninput = updateSteps;
    function showBirth() { birthShown.innerHTML = birthText(birth.value); }
    birth.oninput = showBirth;
    birth.onchange = showBirth;

    if (profile) {
        name.value = profile.name || "";
        birth.value = profile.birthDate || "";
        height.value = profile.heightCm != null ? String(profile.heightCm) : "";
    }
    setGoal(profile && profile.weeklyGoal != null ? profile.weeklyGoal : null);
    showBirth();

    function showError(message) {
        error.textContent = message;
        error.hidden = !message;
    }

    // What to tell the user, top to bottom; the server checks the same.
    function problem() {
        if (!name.value.trim()) return "Name is required.";
        if (birth.value && birth.value >= localIso(today)) return "Date of birth must be in the past.";
        if (birth.value && birth.value < birth.min) return "Date of birth is too far in the past.";
        const h = height.value.trim();
        if (h && !(/^\d+$/.test(h) && Number(h) >= 100 && Number(h) <= 250)) {
            return "Height must be between 100 and 250 cm.";
        }
        const g = goal.value.trim();
        if (g && !(/^\d+$/.test(g) && Number(g) >= 1 && Number(g) <= MAX_GOAL)) {
            return `Weekly goal must be between 1 and ${MAX_GOAL}.`;
        }
        return "";
    }

    form.onsubmit = async function(e) {
        e.preventDefault();
        const message = problem();
        if (message) {
            showError(message);
            return;
        }
        showError("");
        submit.disabled = true;
        try {
            const result = await saveProfile({
                name: name.value.trim(),
                birthDate: birth.value || null,
                heightCm: height.value.trim() ? Number(height.value.trim()) : null,
                weeklyGoal: goalNumber(),
            }, localIso(thisMonday()));
            if (!result.ok) {
                const first = result.data && result.data.errors && result.data.errors[0];
                showError(first && first.message ? first.message : "Something went wrong. Please try again.");
                return;
            }
            state.profile = result.data;
            onSaved(result.data);
        } catch (err) {
            showError("Unable to connect to the server. Please try again.");
        } finally {
            submit.disabled = false;
        }
    };
}

// Below the login layer (z-index 2000): if the login lapses meanwhile, the
// login page shows on top, and this is still here after logging in again.
export function showProfileSetup(onDone) {
    if (document.getElementById("profile-setup")) return;
    const screen = document.createElement("div");
    screen.className = "auth-screen profile-setup";
    screen.id = "profile-setup";
    screen.innerHTML = `
        <div class="auth-page profile-setup-page">
            <h2 class="page-title profile-heading">Welcome!</h2>
            <p class="profile-intro">Tell the app a little about you. Only your name is needed; the rest can wait, and you can change it any time in Settings.</p>
            ${formHtml("Let's go")}
        </div>
    `;
    document.body.appendChild(screen);
    wireForm(null, function() {
        screen.remove();
        if (onDone) onDone();
    });
}

export async function renderProfilePage() {
    clearNavGuard();
    setRoute("#/settings/profile");
    const container = document.getElementById("app-content");
    container.innerHTML = `
        <div class="page-actions page-top">
            <button type="button" class="back-link" id="profile-back-btn"><svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg> Settings</button>
        </div>
        <h2 class="page-title">Profile</h2>
        ${formHtml("Save")}
    `;
    document.getElementById("profile-back-btn").onclick = function() { renderSettingsPage(); };

    // Saving replaces every field, so never save over a profile we haven't
    // loaded: without it, the form stays shut.
    if (!state.profile) {
        try {
            state.profile = await fetchProfile();
        } catch (e) {
            const error = document.getElementById("profile-error");
            if (!error) return;
            error.textContent = "Unable to load your profile. Check your connection and try again.";
            error.hidden = false;
            document.getElementById("profile-submit").disabled = true;
            return;
        }
        if (!document.getElementById("profile-form")) return;   // navigated away meanwhile
    }
    wireForm(state.profile, function() { renderSettingsPage("Profile saved."); });
}
