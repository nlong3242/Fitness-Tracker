import { login, signup } from "../api.js";
import { setToken, hasLoggedInHere } from "../auth.js";

/* Onboarding and Log in: Welcome, four intro slides, Log in, and (for now)
   one Create account form. Shown at startup when there's no login, and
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

const ICON = "icons/apple-touch-icon.png";

// Real screens of the app (images/onboarding, taken from a seeded test run).
const SLIDES = [
    { image: "images/onboarding/plan.webp", title: "Plan your week",
      text: "Make your workouts once, put them on the calendar, and set them to repeat. Today's shows up on Home." },
    { image: "images/onboarding/log.webp", title: "Log every set",
      text: "Last time's numbers are waiting in each row. Tap the set number to do the same again, or type what you did." },
    { image: "images/onboarding/rest.webp", title: "Rest, then go again",
      text: "The rest timer starts on its own after each set, and a stopwatch times the whole workout." },
    { image: "images/onboarding/progress.webp", title: "See yourself improve",
      text: "Your week, streak, latest PR and bodyweight on Home, with a summary after every workout." }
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
    function show(page, { slide = 0, back = false, focusTop = true } = {}) {
        const next = ++order;
        if (page === "welcome") screen.innerHTML = welcomeHtml();
        else if (page === "slides") screen.innerHTML = slideHtml(slide);
        else if (page === "login") screen.innerHTML = loginHtml();
        else screen.innerHTML = signupHtml();
        screen.dataset.page = page;
        screen.scrollTop = 0;
        const body = screen.firstElementChild;
        body.classList.add(back ? "onb-in-back" : "onb-in");
        if (page === "welcome") wireWelcome();
        else if (page === "slides") wireSlide(slide);
        else if (page === "login") wireLogin();
        else wireSignup();
        // A screen reader starts on the new page, not the button just gone.
        if (focusTop && next > 1) {
            const heading = screen.querySelector("h1, h2");
            if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
        }
    }

    // Where "Create an account" and the last slide lead. Sign-up steps
    // replace this form later; for now it's the old Create account form.
    let signupBack = null;
    function toSignup(from) {
        signupBack = from;
        show("signup");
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

    function wireSignup() {
        screen.querySelector("#onb-back").onclick = () => {
            const from = signupBack || { page: "welcome" };
            show(from.page, { slide: from.slide, back: true });
        };
        const email = screen.querySelector("#auth-email");
        const password = screen.querySelector("#auth-password");
        const confirm = screen.querySelector("#auth-confirm");
        const invite = screen.querySelector("#auth-invite");
        wireShow(screen.querySelector("#auth-show"), [password, confirm]);
        // What to tell the user, in the order they'd fix it.
        wireSubmit(screen.querySelector("#auth-form"), function() {
            if (!email.value.trim()) return "Email is required.";
            if (!EMAIL_FORMAT.test(email.value.trim())) return "Invalid email format.";
            if (!password.value) return "Password is required.";
            if (password.value.length < 8) return "Password must be at least 8 characters.";
            if (!confirm.value) return "Password confirmation is required.";
            if (confirm.value !== password.value) return "Passwords do not match.";
            if (!invite.value.trim()) return "Invite code is required.";
            return "";
        }, () => signup(email.value.trim(), password.value, invite.value.trim()));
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

function wireSubmit(form, problem, send) {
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
                showError(serverMessage(result));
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

function backRow(extra = "") {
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
                <button type="button" class="onb-main" id="onb-start">Get started</button>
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
                <button type="button" class="onb-main" id="onb-next">${last ? "Let's set you up" : "Next"}</button>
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
                <button type="submit" class="auth-submit onb-submit" id="auth-submit">Log in</button>
            </form>
            <p class="onb-switch">New here? <button type="button" class="onb-link" id="onb-to-signup">Create an account</button></p>
        </div>`;
}

function signupHtml() {
    return `
        <div class="onb-page onb-signup">
            ${backRow()}
            <form class="auth-panel onb-card" id="auth-form" novalidate>
                <h1 class="onb-card-title">Create account</h1>
                <p class="onb-card-text">You'll need an invite code.</p>
                ${EMAIL_FIELD}
                ${passwordField("new-password", `<span class="auth-hint">At least 8 characters.</span>`)}
                <div class="auth-field">
                    <label class="onb-label" for="auth-confirm">Confirm password</label>
                    <input id="auth-confirm" type="password" name="confirm-password" autocomplete="new-password">
                </div>
                <label class="auth-field">
                    <span class="onb-label">Invite code</span>
                    <input id="auth-invite" type="text" name="invite" autocomplete="off"
                           autocapitalize="off" autocorrect="off" spellcheck="false">
                </label>
                <p class="auth-error" id="auth-error" role="alert" hidden></p>
                <button type="submit" class="auth-submit onb-submit" id="auth-submit">Create account</button>
            </form>
        </div>`;
}
