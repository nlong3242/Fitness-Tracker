import { login, signup } from "../api.js";
import { setToken, hasLoggedInHere } from "../auth.js";

/* Onboarding and Log in: Welcome, four intro slides, Log in, and sign-up
   as steps (the privacy page, whose box must be ticked first, then 1 invite
   code, 2 email and password, which makes the account). Shown at startup when there's no login, and
   whenever the server rejects the token (expired or revoked), see main.js.

   Where it opens: a phone that has never been logged in here gets the
   Welcome page; after Log out or an expired login it goes straight to
   Log in (whose Back still reaches Welcome).

   It's its own full-screen layer above the app, nav and popups rather
   than pages in #app-content: a view whose request just failed may still
   finish drawing, and must not land on top of the login. Moving between
   its screens leaves the address alone, so after logging in the app
   reloads straight back to the page the user was on.

   The forms are real <form>s with autocomplete hints, so iOS offers to
   save the password and fills it in next time. No field is focused on
   open (the keyboard would cover the page). */
let showing = false;

// Something@something.something, no spaces: the server's rule too
// (SignupRequest). The browser's own email check accepts "name@gmail".
const EMAIL_FORMAT = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const ICON = "icons/apple-touch-icon.png";

// Real screens of the app (images/onboarding, taken from a seeded test run).
const SLIDES = [
    { image: "images/onboarding/plan.webp", title: "Plan your week",
      text: "Decide once, show up every time. Put your workouts on the calendar, set them to repeat, and just press Start." },
    { image: "images/onboarding/block.webp", title: "Train without distraction",
      text: "Every \"quick check\" stretches your rest and cools you down. Keep up to 5 apps; the rest wait until you finish." },
    { image: "images/onboarding/log.webp", title: "Log every set",
      text: "No notebook, no guessing. Last time's weights and reps are already there; tap the set number to repeat them." },
    { image: "images/onboarding/rest.webp", title: "Rest, then go again",
      text: "Rest long enough, never too long. The timer starts itself after every set, and a stopwatch keeps the whole session honest." },
    { image: "images/onboarding/progress.webp", title: "See yourself improve",
      text: "Proof the work is paying off. Your streak, latest PR and bodyweight live on Home, with a summary after every workout." }
];

const BACK_GLYPH = `<svg class="back-glyph" viewBox="0 0 10 16" aria-hidden="true"><path d="M8 2 2 8l6 6"/></svg>`;

export function renderLoginPage() {
    // Every failing request reports the expired login; draw the page once
    // so what's being typed isn't wiped.
    if (showing) return;
    showing = true;

    const screen = document.createElement("div");
    screen.className = "auth-screen onb-screen";
    screen.id = "auth-screen";
    document.body.appendChild(screen);

    // Draws one page; `back` makes it come in from the left, as Back does.
    let order = 0;
    function show(page, { slide = 0, back = false, focusTop = true, error = "" } = {}) {
        const next = ++order;
        if (page === "welcome") screen.innerHTML = welcomeHtml();
        else if (page === "slides") screen.innerHTML = slideHtml(slide);
        else if (page === "login") screen.innerHTML = loginHtml();
        else if (page === "privacy") screen.innerHTML = privacyHtml();
        else if (page === "policy") screen.innerHTML = policyHtml();
        else if (page === "step1") screen.innerHTML = inviteStepHtml();
        else screen.innerHTML = accountStepHtml();
        screen.dataset.page = page;
        screen.scrollTop = 0;
        const body = screen.firstElementChild;
        body.classList.add(back ? "onb-in-back" : "onb-in");
        if (page === "welcome") wireWelcome();
        else if (page === "slides") wireSlide(slide);
        else if (page === "login") wireLogin();
        else if (page === "privacy") wirePrivacy();
        else if (page === "policy") wirePolicy();
        else if (page === "step1") wireInviteStep(error);
        else wireAccountStep();
        // A screen reader starts on the new page, not the button just gone.
        if (focusTop && next > 1) {
            const heading = screen.querySelector("h1, h2");
            if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
        }
    }

    /* Sign-up: "Create an account", Skip and the last slide lead to the
       privacy page (tick to agree, then Continue to step 1), whose Back
       returns there. What's typed and the tick are kept while moving
       between the steps. The full policy opens as a page here too
       (policyFrom: where its Back goes), so reading it keeps the sign-up. */
    let signupBack = null;
    let policyFrom = "privacy";
    const draft = { agreed: false, invite: "", email: "", password: "", confirm: "" };
    function toSignup(from) {
        signupBack = from;
        show("privacy");
    }

    function wirePrivacy() {
        screen.querySelector("#onb-back").onclick = () => {
            const from = signupBack || { page: "welcome" };
            show(from.page, { slide: from.slide, back: true });
        };
        const agree = screen.querySelector("#onb-agree");
        const next = screen.querySelector("#auth-submit");
        agree.checked = draft.agreed;
        next.disabled = !draft.agreed;
        agree.onchange = () => { draft.agreed = agree.checked; next.disabled = !agree.checked; };
        screen.querySelector("#onb-read-policy").onclick = () => { policyFrom = "privacy"; show("policy"); };
        screen.querySelector("#auth-form").onsubmit = function(e) {
            e.preventDefault();
            if (draft.agreed) show("step1");
        };
    }

    async function wirePolicy() {
        screen.querySelector("#onb-back").onclick = () => show(policyFrom, { back: true });
        const box = screen.querySelector("#onb-policy");
        try {
            const content = await policyContent();
            if (box.isConnected) box.replaceChildren(...content);
        } catch (e) {
            if (box.isConnected) box.textContent = "Couldn't load the privacy policy. Check your connection and try again.";
        }
    }

    function wireWelcome() {
        screen.querySelector("#onb-start").onclick = () => show("slides", { slide: 0 });
        screen.querySelector("#onb-to-login").onclick = () => show("login");
    }

    function wireSlide(n) {
        screen.querySelector("#onb-back").onclick = () =>
            n === 0 ? show("welcome", { back: true }) : show("slides", { slide: n - 1, back: true });
        screen.querySelector("#onb-skip").onclick = () => toSignup({ page: "slides", slide: n });
        screen.querySelector("#onb-next").onclick = () =>
            n === SLIDES.length - 1 ? toSignup({ page: "slides", slide: n }) : show("slides", { slide: n + 1 });
    }

    function wireLogin() {
        screen.querySelector("#onb-back").onclick = () => show("welcome", { back: true });
        screen.querySelector("#onb-to-signup").onclick = () => toSignup({ page: "login" });
        const email = screen.querySelector("#auth-email");
        const password = screen.querySelector("#auth-password");
        wireShow(screen.querySelector("#auth-show"), [password]);
        wireSubmit(screen.querySelector("#auth-form"), function() {
            if (!email.value.trim()) return "Email is required.";
            if (!password.value) return "Password is required.";
            return "";
        }, () => login(email.value.trim(), password.value));
    }

    function wireInviteStep(error) {
        screen.querySelector("#onb-back").onclick = () => show("privacy", { back: true });
        const invite = screen.querySelector("#auth-invite");
        invite.value = draft.invite;
        const errorLine = screen.querySelector("#auth-error");
        errorLine.textContent = error;
        errorLine.hidden = !error;
        // Checked by the server only with the account (step 2); a wrong
        // code comes back here.
        screen.querySelector("#auth-form").onsubmit = function(e) {
            e.preventDefault();
            draft.invite = invite.value.trim();
            if (!draft.invite) {
                errorLine.textContent = "Invite code is required.";
                errorLine.hidden = false;
                return;
            }
            show("step2");
        };
    }

    function wireAccountStep() {
        const email = screen.querySelector("#auth-email");
        const password = screen.querySelector("#auth-password");
        const confirm = screen.querySelector("#auth-confirm");
        email.value = draft.email;
        password.value = draft.password;
        confirm.value = draft.confirm;
        const keep = () => Object.assign(draft, { email: email.value, password: password.value, confirm: confirm.value });
        screen.querySelector("#onb-back").onclick = () => { keep(); show("step1", { back: true }); };
        screen.querySelector("#onb-privacy-link").onclick = () => { keep(); policyFrom = "step2"; show("policy"); };
        wireShow(screen.querySelector("#auth-show"), [password, confirm]);
        // What to tell the user, in the order they'd fix it.
        wireSubmit(screen.querySelector("#auth-form"), function() {
            if (!email.value.trim()) return "Email is required.";
            if (!EMAIL_FORMAT.test(email.value.trim())) return "Invalid email format.";
            if (!password.value) return "Password is required.";
            if (password.value.length < 8) return "Password must be at least 8 characters.";
            if (!confirm.value) return "Password confirmation is required.";
            if (confirm.value !== password.value) return "Passwords do not match.";
            return "";
        }, () => signup(email.value.trim(), password.value, draft.invite), function(result) {
            // A wrong (or closed) invite code: fix it on step 1.
            const first = result.data && result.data.errors && result.data.errors[0];
            if (!first || first.field !== "inviteCode") return false;
            keep();
            show("step1", { back: true, error: first.message || "Invalid invite code." });
            return true;
        });
    }

    // First screen: Welcome on a phone never logged in here, else Log in.
    show(hasLoggedInHere() ? "login" : "welcome");
}

// One Show/Hide for the password field(s). Tapping it mustn't take focus
// from the field being typed in (on a phone that would drop the keyboard).
function wireShow(button, fields) {
    function set(shown) {
        for (const field of fields) field.type = shown ? "text" : "password";
        button.textContent = shown ? "Hide" : "Show";
        button.setAttribute("aria-pressed", String(shown));
        button.setAttribute("aria-label", shown ? "Hide password" : "Show password");
    }
    button.onmousedown = function(e) { e.preventDefault(); };
    button.onclick = function() { set(fields[0].type === "password"); };
    set(false);
    return set;
}

// rejected(result): handles a refusal itself (true), else its message shows.
function wireSubmit(form, problem, send, rejected = () => false) {
    const error = form.querySelector("#auth-error");
    const submit = form.querySelector("#auth-submit");
    const showButton = form.querySelector("#auth-show");
    function showError(message) {
        error.textContent = message;
        error.hidden = !message;
    }
    form.onsubmit = async function(e) {
        e.preventDefault();
        // Back to dots before sending: iOS offers to save a password only
        // from a password field.
        if (showButton.getAttribute("aria-pressed") === "true") showButton.click();
        const message = problem();
        if (message) {
            showError(message);
            return;
        }
        showError("");
        submit.disabled = true;
        try {
            const result = await send();
            if (!result.ok) {
                if (!rejected(result)) showError(serverMessage(result));
                return;
            }
            setToken(result.data.token);
            // A fresh start loads this account's data and reopens the page
            // in the address (or the last one remembered).
            location.reload();
        } catch (err) {
            showError("Unable to connect to the server. Please try again.");
        } finally {
            submit.disabled = false;
        }
    };
}

// The server's explanation, reworded where its validation text is technical.
function serverMessage(result) {
    const first = result.data && result.data.errors && result.data.errors[0];
    if (first && first.field === "email" && result.status === 400) return "Invalid email format.";
    if (first && first.field === "password" && result.status === 400) return "Password must be 8 to 72 characters.";
    if (first && first.message) return first.message;
    return "Something went wrong. Please try again.";
}

export function backRow(extra = "") {
    return `<div class="onb-top">
        <button type="button" class="back-link" id="onb-back">${BACK_GLYPH} Back</button>${extra}
    </div>`;
}

function welcomeHtml() {
    return `
        <div class="onb-page onb-welcome">
            <div class="onb-middle">
                <div class="onb-icon"><img src="${ICON}" alt=""></div>
                <h1 class="home-title onb-title">Tsu2Track</h1>
                <p class="onb-tagline">Log every set. Beat last time.</p>
                <p class="onb-about">Your gym notebook, made smarter: plan your week, log your sets in a tap, and watch yourself get stronger.</p>
            </div>
            <div class="onb-bottom">
                <button type="button" class="big-btn onb-main" id="onb-start">Get started</button>
                <p class="onb-switch">Already have an account? <button type="button" class="onb-link" id="onb-to-login">Log in</button></p>
            </div>
        </div>`;
}

function slideHtml(n) {
    const slide = SLIDES[n];
    const last = n === SLIDES.length - 1;
    const dots = SLIDES.map((s, i) => `<span class="onb-dot${i === n ? " on" : ""}"></span>`).join("");
    return `
        <div class="onb-page onb-slide" data-slide="${n}">
            ${backRow(`<button type="button" class="onb-skip" id="onb-skip">Skip</button>`)}
            <div class="onb-middle">
                <div class="onb-phone"><img src="${slide.image}" alt="" width="390" height="672"></div>
                <h2 class="onb-slide-title">${slide.title}</h2>
                <p class="onb-slide-text">${slide.text}</p>
            </div>
            <div class="onb-bottom">
                <div class="onb-dots" role="img" aria-label="Page ${n + 1} of ${SLIDES.length}">${dots}</div>
                <button type="button" class="big-btn onb-main" id="onb-next">${last ? "Let's set you up" : "Next"}</button>
            </div>
        </div>`;
}

function passwordField(autocomplete, hint = "") {
    return `
        <div class="auth-field">
            <label class="onb-label" for="auth-password">Password</label>
            <div class="auth-password-row onb-password-row">
                <input id="auth-password" type="password" name="password" autocomplete="${autocomplete}">
                <button type="button" class="onb-show" id="auth-show" aria-controls="auth-password"></button>
            </div>
            ${hint}
        </div>`;
}

const EMAIL_FIELD = `
    <label class="auth-field">
        <span class="onb-label">Email</span>
        <input id="auth-email" type="email" name="email" autocomplete="username"
               autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="email">
    </label>`;

function loginHtml() {
    return `
        <div class="onb-page onb-login">
            ${backRow()}
            <div class="onb-brand">
                <div class="onb-icon small"><img src="${ICON}" alt=""></div>
                <p class="home-title onb-title small" aria-hidden="true">Tsu2Track</p>
            </div>
            <form class="auth-panel onb-card" id="auth-form" novalidate>
                <h1 class="onb-card-title">Welcome back</h1>
                <p class="onb-card-text">Log in to pick up where you left off.</p>
                ${EMAIL_FIELD}
                ${passwordField("current-password")}
                <p class="auth-error" id="auth-error" role="alert" hidden></p>
                <button type="submit" class="big-btn auth-submit onb-submit" id="auth-submit">Log in</button>
            </form>
            <p class="onb-switch">New here? <button type="button" class="onb-link" id="onb-to-signup">Create an account</button></p>
        </div>`;
}

// Sign-up steps: ‹ Back, "Step n of 5" and a progress bar, a question,
// a short line, the field(s), the button at the bottom.
const STEPS = 5;   // onboarding.css sizes the bar for each of them

export function stepHtml(n, title, text, fields, button, after = "") {
    return `
        <form class="onb-page onb-step" id="auth-form" data-step="${n}" novalidate>
            ${backRow(`<span class="onb-step-count">Step ${n} of ${STEPS}</span>`)}
            <div class="onb-progress" role="progressbar" aria-label="Sign-up" aria-valuemin="1"
                 aria-valuemax="${STEPS}" aria-valuenow="${n}"><span></span></div>
            <div class="onb-step-body">
                <h1 class="onb-step-title">${title}</h1>
                <p class="onb-step-text">${text}</p>
                ${fields}
                <p class="auth-error" id="auth-error" role="alert" hidden></p>
            </div>
            <div class="onb-bottom">
                <button type="submit" class="big-btn onb-main" id="auth-submit">${button}</button>${after}
            </div>
        </form>`;
}

function inviteStepHtml() {
    return stepHtml(1, "Got an invite code?",
        "Tsu2Track is invite-only for now. Whoever invited you has the code.", `
        <label class="auth-field">
            <span class="onb-label">Invite code</span>
            <input id="auth-invite" type="text" name="invite" autocomplete="off"
                   autocapitalize="off" autocorrect="off" spellcheck="false">
        </label>`, "Continue");
}

function accountStepHtml() {
    return stepHtml(2, "Make your account", "You'll log in with these.", `
        ${EMAIL_FIELD}
        ${passwordField("new-password", `<span class="auth-hint">At least 8 characters.</span>`)}
        <div class="auth-field">
            <label class="onb-label" for="auth-confirm">Confirm password</label>
            <input id="auth-confirm" type="password" name="confirm-password" autocomplete="new-password">
        </div>`, "Create account",
        `<p class="onb-switch">How your data is kept: <button type="button" class="onb-link" id="onb-privacy-link">Privacy policy</button></p>`);
}

/* Before the invite code: what happens to their data in three lines, and
   "I'm 16 or older and agree to the Privacy Policy" (the policy opens in the app) right above
   Continue, which stays off until it's ticked. Laid out like the slides. */
const PIX = 'viewBox="0 0 10 10" shape-rendering="crispEdges" aria-hidden="true"';
const PRIVACY_POINTS = [
    { title: "Only what the app needs", text: "Your email, name, workouts and bodyweight.",
      icon: `<svg ${PIX}><rect x="1" y="1" width="8" height="8" class="pix-line"/><rect x="3" y="3" width="4" height="1" class="pix-ink"/><rect x="3" y="5" width="4" height="1" class="pix-ink"/></svg>` },
    { title: "Health steps stay on your phone", text: "They're shown on Home and never sent to us.",
      icon: `<svg ${PIX}><rect x="2.5" y="0.5" width="5" height="9" class="pix-line"/><rect x="4" y="7" width="2" height="1" class="pix-rose"/></svg>` },
    { title: "No ads, no selling", text: "We never sell your data or track you.",
      icon: `<svg viewBox="1 0 10 10" shape-rendering="crispEdges" aria-hidden="true"><rect x="3" y="2" width="6" height="5" class="pix-rose"/><rect x="4" y="7" width="4" height="1" class="pix-rose"/><rect x="5" y="8" width="2" height="1" class="pix-rose"/><rect x="2" y="1" width="8" height="1" class="pix-ink"/><rect x="2" y="2" width="1" height="5" class="pix-ink"/><rect x="9" y="2" width="1" height="5" class="pix-ink"/><rect x="3" y="7" width="1" height="1" class="pix-ink"/><rect x="8" y="7" width="1" height="1" class="pix-ink"/><rect x="4" y="8" width="1" height="1" class="pix-ink"/><rect x="7" y="8" width="1" height="1" class="pix-ink"/><rect x="5" y="9" width="2" height="1" class="pix-ink"/><rect x="3" y="4" width="1" height="1" class="pix-light"/><rect x="4" y="5" width="1" height="1" class="pix-light"/><rect x="5" y="6" width="1" height="1" class="pix-light"/><rect x="6" y="5" width="1" height="1" class="pix-light"/><rect x="7" y="4" width="1" height="1" class="pix-light"/><rect x="8" y="3" width="1" height="1" class="pix-light"/></svg>` }
];

function privacyHtml() {
    const points = PRIVACY_POINTS.map(p => `
        <li><span class="onb-privacy-icon">${p.icon}</span>
            <span class="onb-privacy-point"><b>${p.title}</b><span>${p.text}</span></span></li>`).join("");
    return `
        <form class="onb-page onb-privacy" id="auth-form" novalidate>
            ${backRow()}
            <div class="onb-middle">
                <div class="onb-privacy-lock" aria-hidden="true">
                    <svg viewBox="0 0 13 13" shape-rendering="crispEdges">
                        <rect x="4" y="1" width="5" height="1" class="pix-ink"/>
                        <rect x="3" y="2" width="1" height="4" class="pix-ink"/><rect x="9" y="2" width="1" height="4" class="pix-ink"/>
                        <rect x="2" y="6" width="9" height="6" class="pix-ink"/>
                        <rect x="3" y="7" width="7" height="4" class="pix-rose"/>
                        <rect x="6" y="8" width="1" height="2" class="pix-ink"/>
                    </svg>
                </div>
                <h1 class="onb-slide-title">We care about your privacy</h1>
                <p class="onb-slide-text">Before you make an account, here's how Tsu2Track looks after your data.</p>
                <ul class="onb-privacy-points">${points}</ul>
            </div>
            <div class="onb-bottom">
                <label class="onb-agree">
                    <input type="checkbox" id="onb-agree">
                    <span class="onb-agree-box" aria-hidden="true"><svg viewBox="0 0 12 10"><path d="M1.5 5l3 3 6-6.5"/></svg></span>
                    <span>I'm 16 or older and agree to the <button type="button" class="onb-link" id="onb-read-policy">Privacy Policy</button></span>
                </label>
                <button type="submit" class="big-btn onb-main" id="auth-submit">Continue</button>
            </div>
        </form>`;
}

function policyHtml() {
    return `
        <div class="onb-page onb-policy-page">
            ${backRow()}
            <div class="onb-policy" id="onb-policy">Loading…</div>
        </div>`;
}

/* The policy's own page (privacy.html, bundled with the app), minus its
   links back to the app. Also Settings › Privacy policy's. */
export async function policyContent() {
    const response = await fetch("privacy.html", { cache: "no-cache" });
    if (!response.ok) throw new Error(String(response.status));
    const doc = new DOMParser().parseFromString(await response.text(), "text/html");
    const main = doc.querySelector("main.policy");
    if (!main) throw new Error("no policy");
    main.querySelectorAll(".back-top, .back").forEach(el => el.remove());
    return [...main.children].map(el => document.importNode(el, true));
}
