import { saveProfile } from "../api.js";
import { state } from "../state.js";
import { ICON, stepHtml } from "./login.js";
import { escapeHtml } from "../utils/format.js";
import { birthText, MAX_GOAL, youngestBirth, TOO_YOUNG } from "./profile.js";
import { renderHomePage } from "./home.js";
import { renderCreateWorkoutPage } from "./workouts.js";
import { setActiveTab } from "../components/bottomNav.js";
import { showPermissionsIntro } from "./permissions.js";
import { isoOf, thisMondayIso } from "../utils/dates.js";

/* Sign-up steps 3–5 and Done, for an account with no profile yet: right
   after Create account (the app restarts logged in), or any later start
   until it's saved, so closing the app part-way picks up here again.
   3 Name (needed), 4 weekly goal (− 3 +), 5 Date of Birth and Height
   (optional: Finish, or Skip for now), which saves it all; then Done:
   "Make my first workout" (Create Workout) or "look around first" (Home).

   Its own layer like the login page, one step lower (onboarding.css .onb-setup,
   z-index 1900), so a lapsed login still shows on top of it. Step 3 has
   no Back: the account is already made. */
export function showSetupSteps() {
    if (document.getElementById("setup-screen")) return;
    const screen = document.createElement("div");
    screen.className = "auth-screen onb-screen onb-setup";
    screen.id = "setup-screen";
    document.body.appendChild(screen);

    const draft = { name: "", goal: 3, birth: "", height: "" };
    let shown = 0;

    function show(page, { back = false } = {}) {
        if (page === "name") screen.innerHTML = nameHtml();
        else if (page === "goal") screen.innerHTML = goalHtml();
        else if (page === "about") screen.innerHTML = aboutHtml();
        else screen.innerHTML = doneHtml(draft.name);
        screen.dataset.page = page;
        screen.scrollTop = 0;
        screen.firstElementChild.classList.add(back ? "onb-in-back" : "onb-in");
        if (page === "name") wireName();
        else if (page === "goal") wireGoal();
        else if (page === "about") wireAbout();
        else wireDone();
        if (shown++ > 0) {
            const heading = screen.querySelector("h1");
            if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
        }
    }

    const $ = sel => screen.querySelector(sel);
    function showError(message) {
        $("#auth-error").textContent = message;
        $("#auth-error").hidden = !message;
    }

    function wireName() {
        // No way back: the account is made. Hidden, so nothing moves.
        $("#onb-back").style.visibility = "hidden";
        const name = $("#setup-name");
        name.value = draft.name;
        $("#auth-form").onsubmit = function(e) {
            e.preventDefault();
            draft.name = name.value.trim();
            if (!draft.name) return showError("Name is required.");
            show("goal");
        };
    }

    function wireGoal() {
        const value = $("#setup-goal");
        const minus = $("#setup-goal-minus");
        const plus = $("#setup-goal-plus");
        function set(n) {
            draft.goal = Math.max(1, Math.min(MAX_GOAL, n));
            value.textContent = String(draft.goal);
            minus.disabled = draft.goal <= 1;
            plus.disabled = draft.goal >= MAX_GOAL;
        }
        minus.onclick = () => set(draft.goal - 1);
        plus.onclick = () => set(draft.goal + 1);
        set(draft.goal);
        $("#onb-back").onclick = () => show("name", { back: true });
        $("#auth-form").onsubmit = function(e) {
            e.preventDefault();
            show("about");
        };
    }

    function wireAbout() {
        const birth = $("#setup-birth");
        const birthShown = $("#setup-birth-text");
        const height = $("#setup-height");
        const today = new Date();
        // The picker stops at 16 years ago (profile.js MIN_AGE).
        birth.max = youngestBirth(today);
        birth.min = isoOf(new Date(today.getFullYear() - 120, today.getMonth(), today.getDate()));
        birth.value = draft.birth;
        height.value = draft.height;
        const showBirth = () => { birthShown.innerHTML = birth.value ? birthText(birth.value) : ""; };
        birth.oninput = showBirth;
        birth.onchange = showBirth;
        showBirth();
        const keep = () => Object.assign(draft, { birth: birth.value, height: height.value.trim() });
        $("#onb-back").onclick = () => { keep(); show("goal", { back: true }); };

        // What to fix, in order; the server checks the same (profile.js).
        function problem() {
            if (draft.birth && draft.birth >= isoOf(today)) return "Date of birth must be in the past.";
            if (draft.birth && draft.birth > birth.max) return TOO_YOUNG;
            if (draft.birth && draft.birth < birth.min) return "Date of birth is too far in the past.";
            const h = draft.height;
            if (h && !(/^\d+$/.test(h) && Number(h) >= 100 && Number(h) <= 250)) return "Height must be between 100 and 250 cm.";
            return "";
        }
        async function save(withAbout) {
            const submit = $("#auth-submit");
            const skip = $("#setup-skip");
            submit.disabled = skip.disabled = true;
            showError("");
            try {
                const result = await saveProfile({
                    name: draft.name,
                    birthDate: withAbout && draft.birth ? draft.birth : null,
                    heightCm: withAbout && draft.height ? Number(draft.height) : null,
                    weeklyGoal: draft.goal
                }, thisMondayIso());
                if (!result.ok) {
                    const first = result.data && result.data.errors && result.data.errors[0];
                    showError(first && first.message ? first.message : "Something went wrong. Please try again.");
                    return;
                }
                state.profile = result.data;
                show("done");
            } catch (err) {
                showError("Unable to connect to the server. Please try again.");
            } finally {
                if ($("#auth-submit")) { $("#auth-submit").disabled = false; $("#setup-skip").disabled = false; }
            }
        }
        $("#auth-form").onsubmit = function(e) {
            e.preventDefault();
            keep();
            const message = problem();
            if (message) return showError(message);
            save(true);
        };
        $("#setup-skip").onclick = () => { keep(); save(false); };
    }

    function wireDone() {
        // Create Workout over the Workouts tab, where its Back leads.
        $("#setup-first-workout").onclick = async function() {
            screen.remove();
            await setActiveTab("workouts");
            renderCreateWorkoutPage();
            showPermissionsIntro();
        };
        $("#setup-look-around").onclick = function() {
            screen.remove();
            // Home again, now with the name and the goal.
            renderHomePage();
            showPermissionsIntro();
        };
    }

    show("name");
}

function nameHtml() {
    return stepHtml(3, "What should we call you?", "It's how Home says hi.", `
        <label class="auth-field">
            <span class="onb-label">Name</span>
            <input id="setup-name" type="text" name="name" maxlength="40" autocomplete="nickname"
                   autocapitalize="words" spellcheck="false">
        </label>`, "Continue");
}

function goalHtml() {
    return stepHtml(4, "How many workouts a week?",
        "Your streak counts the weeks you hit it. You can change it any time in Settings.", `
        <div class="onb-goal">
            <button type="button" class="btn-secondary onb-goal-step" id="setup-goal-minus" aria-label="One fewer">−</button>
            <span class="onb-goal-value" id="setup-goal" aria-live="polite"></span>
            <button type="button" class="btn-secondary onb-goal-step" id="setup-goal-plus" aria-label="One more">+</button>
        </div>
        <p class="onb-goal-unit">workouts a week</p>`, "Continue");
}

function aboutHtml() {
    return stepHtml(5, "A bit about you",
        "Optional. Your age and height sit on your profile, nothing else uses them yet.", `
        <div class="onb-pair">
            <label class="auth-field">
                <span class="onb-label">Date of Birth</span>
                <span class="onb-date">
                    <span id="setup-birth-text"></span>
                    <input id="setup-birth" type="date" aria-label="Date of birth">
                </span>
            </label>
            <label class="auth-field">
                <span class="onb-label">Height (cm)</span>
                <input id="setup-height" type="text" inputmode="numeric" autocomplete="off" maxlength="3">
            </label>
        </div>`, "Finish",
        `<p class="onb-switch"><button type="button" class="onb-link muted" id="setup-skip">Skip for now</button></p>`);
}

function doneHtml(name) {
    return `
        <div class="onb-page onb-done">
            <div class="onb-middle">
                <div class="onb-icon"><img src="${ICON}" alt=""></div>
                <h1 class="onb-slide-title">You're all set, ${escapeHtml(name)}</h1>
                <p class="onb-slide-text">Start by making your first workout: give it a name and pick its exercises from the library.</p>
            </div>
            <div class="onb-bottom">
                <button type="button" class="big-btn onb-main" id="setup-first-workout">Make my first workout</button>
                <p class="onb-switch">or <button type="button" class="onb-link" id="setup-look-around">look around first</button></p>
            </div>
        </div>`;
}

