/* Shared parts of the browser tests (run with `npm test` in this folder;
   see run.cjs, which starts the throwaway backend and front end).

   Each test file calls run(async t => { ... }) and gets:
   - t.page: a 390 × 844 Chrome page (an iPhone-sized screen) whose calls
     to the backend on :8080 are sent to the throwaway one (API) instead,
   - t.check(name, ok, detail): one PASS / FAIL line,
   - t.api(method, path, body): the backend as the test's own account,
   - helpers below (wait, toSec, shot, startWorkout...).

   A test never talks to :8080: that's the real backend with real data. */
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");
/* CSS_USAGE_DIR: at every t.shot(), also note which CSS declarations do
   anything on screen (extras/cssUsage.cjs), into <dir>/<prefix>.json, for
   extras/css-prune.cjs. Off in normal runs. */
const CSS_USAGE_DIR = process.env.CSS_USAGE_DIR;
const cssUsage = CSS_USAGE_DIR ? require("./extras/cssUsage.cjs") : null;
const cssTotal = {};

const API = process.env.API;
const APP = process.env.APP || "http://127.0.0.1:5591/";
if (!API || /:8080\b/.test(API)) {
    throw new Error("API must point at a throwaway backend, never :8080. Run the tests with `npm test`.");
}

const SHOTS = path.resolve(__dirname, "../../test screenshots");
const INVITE_CODE = "test";

const CHROME_PATHS = [
    process.env.CHROME,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome"
].filter(Boolean);

function findChrome() {
    const found = CHROME_PATHS.find(p => fs.existsSync(p));
    if (!found) throw new Error("No Chrome or Edge found. Set CHROME to its path.");
    return found;
}

const wait = ms => new Promise(r => setTimeout(r, ms));

// "01:30" or "1:30" → 90.
function toSec(text) {
    const [m, s] = text.split(":").map(Number);
    return m * 60 + s;
}

// The Monday of this week (YYYY-MM-DD), as the app sends it with a profile.
// A day as the app sends it, YYYY-MM-DD (local time).
function iso(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// The day n days after (or before) a YYYY-MM-DD day.
function addDays(day, n) {
    const [y, m, d] = day.split("-").map(Number);
    return iso(new Date(y, m - 1, d + n));
}

function monday() {
    const d = new Date();
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return d.toLocaleDateString("en-CA");
}

async function request(method, urlPath, token, body) {
    const res = await fetch(API + urlPath, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${urlPath} → ${res.status} ${text}`);
    return text ? JSON.parse(text) : null;
}

/* The seeded workout's exercises, by name: the ones the tests were written
   against (the first alphabetically before the list grew to 800+), so new
   built-ins sorting earlier don't change every test's workout. All weight
   & reps and two-sided. */
const SEED_EXERCISES = ["Barbell Bench Press", "Arnold Press", "Assisted Dip", "Assisted Pull-Up",
    "Barbell Back Squat", "Barbell Curl", "Barbell Floor Press", "Barbell Glute Bridge",
    "Barbell Hip Thrust", "Barbell Row", "Barbell Shrug", "Behind-the-Neck Press"];

/* A new account with a profile, and a workout of `exercises` built-in
   weight & reps exercises (two-sided ones, so a set is one row). */
async function seedAccount({ prefix, workoutName, exercises = 1, restSeconds }) {
    const email = `${prefix}${Date.now()}${Math.floor(Math.random() * 1000)}@test.dev`;
    const { token } = await request("POST", "/auth/signup", null,
        { email, password: "password123", inviteCode: INVITE_CODE });
    await request("PUT", `/profile?weekStart=${monday()}`, token, { name: "Tester", weeklyGoal: 3 });
    if (restSeconds !== undefined) await request("PUT", "/profile/rest-seconds", token, { seconds: restSeconds });
    const workout = await request("POST", "/workouts", token, { name: workoutName });
    const all = await request("GET", "/exercises", token);
    if (exercises > SEED_EXERCISES.length) throw new Error(`at most ${SEED_EXERCISES.length} seeded exercises`);
    const picks = SEED_EXERCISES.slice(0, exercises).map(name => {
        const e = all.find(x => x.name === name);
        if (!e) throw new Error(`seed exercise missing: ${name}`);
        return e;
    });
    for (const e of picks) await request("POST", `/workouts/${workout.id}/exercises/${e.id}/link`, token);
    return { token, workout };
}

/* Resolves when a request matching test() has finished (or failed): unlike
   waitForResponse, its body has arrived, so the page is about to use it. */
function untilRequestDone(page, test) {
    return new Promise(resolve => {
        const done = req => {
            if (!test(req)) return;
            page.off("requestfinished", done);
            page.off("requestfailed", done);
            resolve();
        };
        page.on("requestfinished", done);
        page.on("requestfailed", done);
    });
}

/* Waits until the app has finished starting up, i.e. its one check for a
   workout in progress (main.js restoreInProgressSession, the last call
   before it opens the page) has come back. Seeding data any earlier can
   race it: a session the test opens and finishes through the API could be
   seen open, and Start then asks to discard it (a test that hangs). The
   page's own resource timings are per page load, so a reload starts over. */
async function appStarted(page) {
    await page.waitForFunction(() => performance.getEntriesByType("resource")
        .some(e => e.name.includes("/sessions/unfinished") && e.responseEnd > 0), { timeout: 15000 });
}

/* The test's clock (t.clock), for what's about time itself: the rest
   timer, the stopwatch. Runs in the page. Once installed, Date stands
   still until the test moves it on with tick(ms), so a timer reads exactly
   what the test expects on any machine, and "10 s later" takes no time.
   Timeouts of 1 s or more (the rest pop-up leaving, say) wait for the
   test's clock too; shorter ones are the app's own UI and stay real, as do
   intervals (the timers redraw from Date every 250-500 ms, so a tick shows
   within half a second). Kept in sessionStorage, so it survives a reload. */
function fakeClock() {
    const KEY = "__testClock";
    let state;
    try { state = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { return; }
    if (!state || window.__testClock) return;

    const RealDate = Date;
    const realSetTimeout = window.setTimeout.bind(window);
    const realClearTimeout = window.clearTimeout.bind(window);
    const save = () => sessionStorage.setItem(KEY, JSON.stringify(state));
    const now = () => state.now;

    class TestDate extends RealDate {
        constructor(...args) { if (args.length) super(...args); else super(now()); }
        static now() { return now(); }
    }
    window.Date = TestDate;

    // Long timeouts: due at a time on the test's clock, run by tick().
    const due = new Map();
    let nextId = 1e9;
    window.setTimeout = (fn, ms = 0, ...args) => {
        if (!(ms >= 1000) || typeof fn !== "function") return realSetTimeout(fn, ms, ...args);
        const id = nextId++;
        due.set(id, { at: now() + ms, run: () => fn(...args) });
        return id;
    };
    window.clearTimeout = id => (due.delete(id) ? undefined : realClearTimeout(id));

    window.__testClock = {
        tick(ms) {
            const target = state.now + ms;
            for (;;) {
                let first = null;
                for (const [id, d] of due) if (d.at <= target && (!first || d.at < first[1].at)) first = [id, d];
                if (!first) break;
                due.delete(first[0]);
                state.now = Math.max(state.now, first[1].at);
                first[1].run();
            }
            state.now = target;
            save();
            return state.now;
        }
    };
}

/* Runs one test file: seeds the account, opens the app logged in on
   `hash`, hands over to body(t), then prints the result and exits.
   t.setOnRequest(fn): fn(req, url) may answer a request itself (e.g. abort
   it to fake a lost connection) by returning true. */
function run(seed, hash, body) {
    let failures = 0;
    let checks = 0;
    let onRequest = null;
    let settled = null;
    let browser;
    let page;

    function check(name, ok, detail) {
        checks++;
        console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail !== undefined ? `  (${detail})` : ""}`);
        if (!ok) failures++;
    }

    (async () => {
        const { token, workout } = await seedAccount(seed);
        browser = await puppeteer.launch({ executablePath: findChrome(), headless: true });
        page = await browser.newPage();
        // SCALE=3 takes the screenshots at an iPhone's sharpness (3 device
        // pixels per CSS pixel); 1 by default, as small files are enough for
        // the checks. Layout and sizes in CSS px are the same either way.
        await page.setViewport({ width: 390, height: 844, deviceScaleFactor: Number(process.env.SCALE) || 1 });
        // SLOW=4 makes the page's CPU 4× slower: a fast PC acting like CI.
        if (Number(process.env.SLOW) > 1) await page.emulateCPUThrottling(Number(process.env.SLOW));
        /* Pages slide in when opened (utils/pageTransition.js); a tap on a
           page still sliding can land a few px off. Tests run as with iOS
           Reduce Motion (a fade, nothing moves) unless they're about the
           motion itself (seed.motion). */
        if (!seed.motion) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
        await page.setRequestInterception(true);
        /* Calls not answered yet, for t.settle(), counted in the page by
           wrapping fetch (all the app's API calls go through it). Not from
           Puppeteer's request events: the URL rewrite below leaves some
           requests never reported finished. */
        await page.evaluateOnNewDocument(() => {
            const realFetch = window.fetch.bind(window);
            window.__pendingFetches = 0;
            window.fetch = (...args) => {
                window.__pendingFetches++;
                // Counted down once the body is read too, as the app reads it.
                return realFetch(...args).then(res => {
                    const body = res.clone().arrayBuffer().catch(() => {});
                    body.finally(() => { window.__pendingFetches--; });
                    return res;
                }, err => { window.__pendingFetches--; throw err; });
            };
        });
        /* Quiet: no fetch open and no one-off animation running (a sliding
           bar, a scroll), across two frames: an answer can set off the next
           call, a rebuilt page its own animation. Looping animations (a
           pulsing light) never end, so they don't count, nor do the rest
           timer's rings, which ease to each new value 4 times a second
           while a rest runs. */
        settled = () => page.waitForFunction(() => new Promise(resolve => {
            const busy = () => window.__pendingFetches > 0 || document.getAnimations().some(a =>
                a.playState === "running" && a.effect && a.effect.getTiming().iterations !== Infinity
                && !(a.effect.target && a.effect.target.closest && a.effect.target.closest(".rest-ring-arc")));
            if (busy()) return resolve(false);
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(!busy())));
        }), { timeout: 15000, polling: 20 });
        page.on("request", req => {
            let url = req.url();
            if (url.startsWith("http://127.0.0.1:8080")) url = url.replace("http://127.0.0.1:8080", API);
            if (onRequest && onRequest(req, url)) return;
            req.continue(url !== req.url() ? { url } : undefined);
        });
        page.on("pageerror", e => check(`no page error (${e.message})`, false));
        await page.evaluateOnNewDocument(fakeClock); // does nothing until t.clock.install()

        // Log in by token, then load the page fresh so the app starts with it.
        await page.goto(APP, { waitUntil: "domcontentloaded" });
        await page.evaluate(t => { localStorage.clear(); localStorage.setItem("fitness.authToken", t); }, token);
        await page.goto(APP + hash, { waitUntil: "domcontentloaded" });
        await page.reload({ waitUntil: "domcontentloaded" });
        await appStarted(page);

        fs.mkdirSync(SHOTS, { recursive: true });
        const t = {
            page,
            check,
            workout,
            api: (method, urlPath, reqBody) => request(method, urlPath, token, reqBody),
            setOnRequest: fn => { onRequest = fn; },
            /* For checking that something did NOT happen: waits until no API
               call is in flight and the page has drawn twice since, so
               whatever the answers set off has run. */
            settle: () => settled(),
            /* Clicks `selector` once it's visible. Pages that draw twice
               (from the cache, then with the server's answer) can swap the
               element out between finding and clicking it; then it's found
               again and clicked, as a person's tap would land on the new one. */
            async tap(selector) {
                for (let tries = 1; ; tries++) {
                    try {
                        const el = await page.waitForSelector(selector, { visible: true });
                        return await el.click();
                    } catch (e) {
                        if (tries >= 5 || !/detached|not clickable|not an Element/i.test(e.message)) throw e;
                    }
                }
            },
            /* Home's day strip: scrolled a week back (-1) or on (1) and
               the same weekday tapped, as a person would; returns once
               that week is the one picked. */
            async scrollWeek(by) {
                await page.waitForSelector("#home-days .home-day.selected");
                const target = await page.evaluate(by => {
                    const el = document.getElementById("home-days");
                    const sel = el.querySelector(".home-day.selected");
                    const days = [...el.children];
                    const target = days[days.indexOf(sel) + 7 * by];
                    const monday = days[days.indexOf(target) - days.indexOf(target) % 7];
                    el.scrollTo({ left: monday.offsetLeft - days[0].offsetLeft, behavior: "instant" });
                    return target.dataset.date;
                }, by);
                await page.waitForFunction(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
                await this.tap(`#home-days .home-day[data-date="${target}"]`);
                await page.waitForSelector(`#home-days .home-day.selected.in-week[data-date="${target}"]`, { timeout: 5000 });
            },
            /* Live and editing workout pages (views/activeWorkout.js,
               editSession.js), shared by many scripts. */
            // Shows exercise n (1-based) by its pill.
            async goToPill(n) {
                await page.click(`#exercise-pills .exercise-pill:nth-child(${n})`);
                await page.waitForSelector(`#exercise-pills .exercise-pill:nth-child(${n}).active`);
                await settled();
            },
            /* Adds a set to the showing exercise, types weight × reps and
               leaves the row, which saves it; returns once it's saved. */
            async logSet(weight, reps) {
                const rows = ".exercise-card.active .set-input-row";
                const before = (await page.$$(rows)).length;
                await page.click(".exercise-card.active .add-set-btn");
                await page.waitForFunction((s, n) => document.querySelectorAll(s).length === n + 1, {}, rows, before);
                const row = (await page.$$(rows)).pop();
                const posted = page.waitForResponse(r => r.request().method() === "POST" && /\/sets\?exerciseId=/.test(r.url()),
                    { timeout: 15000 });
                await (await row.$(".weight-input")).type(String(weight));
                await (await row.$(".reps-input")).type(String(reps));
                await page.evaluate(() => document.activeElement.blur());
                await posted;
                await page.waitForFunction(s => { const all = document.querySelectorAll(s); return all.length > 0 && all[all.length - 1].classList.contains("saved"); }, {}, rows);
                await settled();
            },
            // Closes an open ⋮ menu by tapping outside it.
            async closeMenu() {
                await page.mouse.click(4, 4); // the backdrop
                await page.waitForFunction(() => !document.querySelector(".action-menu-item"));
            },
            // Types into the picker's search and waits for the list to narrow:
            // every row one that matches by name or by another name it goes by.
            async searchPicker(text) {
                const lower = text.toLowerCase();
                const matching = (await request("GET", "/exercises", token))
                    .filter(e => `${e.name} ${e.alsoCalled || ""}`.toLowerCase().includes(lower))
                    .map(e => e.name);
                await page.waitForSelector("#picker-list .picker-checkbox");
                await page.type("#picker-search", text);
                await page.waitForFunction(ok => {
                    const names = [...document.querySelectorAll("#picker-list .picker-select-name")]
                        .map(n => n.textContent.replace(/Custom$/, "").trim());
                    return names.length > 0 && names.every(n => ok.includes(n));
                }, { timeout: 15000 }, matching);
            },
            // Ticks a picker row, waits for Add to enable, and taps it.
            async pickAndAdd(row) {
                await row.click();
                await page.waitForSelector("#picker-add-btn:not([disabled])");
                await page.click("#picker-add-btn");
            },
            // Next until the review (Finish) shows.
            async toReview() {
                for (let i = 0; i < 8 && !(await page.$("#summary-finish-btn")); i++) {
                    await page.click("#exercise-nav-next");
                    await settled();
                }
                await page.waitForSelector("#summary-finish-btn", { visible: true });
            },
            // After a reload: the app has its profile and has opened the page.
            appStarted: () => appStarted(page),
            /* A finished workout of workoutId, through the API: started, the
               sets logged (sets: [[exercise, body], ...], body as the app
               sends it, e.g. { weight: 80, reps: 5 }), then finished.
               Answers the session as it was started ({ id, date, ... }). */
            async finishedSession(workoutId, sets) {
                const session = await request("POST", `/workouts/${workoutId}/sessions`, token, {});
                for (const [exercise, body] of sets) {
                    await request("POST", `/sessions/${session.id}/sets?exerciseId=${exercise.id}`, token, body);
                }
                await request("POST", `/sessions/${session.id}/finish`, token, {});
                return session;
            },
            // The open ⋮ menu's items, in order.
            menuLabels: () => page.$$eval(".action-menu-item", els => els.map(e => e.textContent)),
            // Taps the ⋮ menu's item that reads exactly `label` (once the
            // menu is open); a missing one fails with the items there are.
            menuPick: async label => {
                await page.waitForSelector(".action-menu-item");
                const found = await page.$$eval(".action-menu-item", (items, l) => {
                    const item = items.find(i => i.textContent.trim() === l);
                    if (item) item.click();
                    return item ? null : items.map(i => i.textContent.trim());
                }, label);
                if (found) throw new Error(`No "${label}" in the menu: ${found.join(", ")}`);
            },
            // The pinned top: Back, the name and the four boxes in it, and they stay
            // put while the rest scrolls (a spacer makes it long enough to).
            pinnedTop: back => page.evaluate(async back => {
                const head = document.querySelector("#app-content .pinned-head");
                if (!head) return { head: false };
                const stats = head.querySelector(".summary-stats");
                const inside = {
                    sticky: getComputedStyle(head).position === "sticky",
                    back: !!head.querySelector(back),
                    title: !!head.querySelector(".page-title"),
                    boxes: stats ? stats.querySelectorAll(".stat-box").length : 0
                };
                const spacer = document.createElement("div");
                spacer.className = "test-spacer";
                spacer.textContent = " ";
                spacer.setAttribute("aria-hidden", "true");
                document.getElementById("app-content").appendChild(spacer);
                spacer.style.height = "2000px";
                const scroller = document.getElementById("app-scroll");
                scroller.scrollTop = 0;
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
                const before = stats.getBoundingClientRect().top;
                scroller.scrollTop = 600;
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
                const after = stats.getBoundingClientRect().top;
                const scrolled = head.classList.contains("scrolled");
                const rest = document.querySelector("#app-content > :not(.pinned-head):not(.test-spacer):not(.page-strip):not([hidden])");
                scroller.scrollTop = 0;
                spacer.remove();
                await new Promise(r => requestAnimationFrame(r));
                return { head: true, ...inside, stays: Math.abs(after - before) < 1, scrolled, restScrolls: !!rest };
            }, back),
            // The app's next call matching method and pattern (a regex, as a
            // string) gets `status`, made in the page; the rest go through.
            failNext: (method, pattern, status) => page.evaluate((method, pattern, status) => {
                const real = window.fetch;
                window.fetch = (url, opts) => {
                    if ((opts && opts.method || "GET") === method && new RegExp(pattern).test(String(url))) {
                        window.fetch = real;
                        return Promise.resolve(new Response("{}", { status, headers: { "Content-Type": "application/json" } }));
                    }
                    return real(url, opts);
                };
            }, method, pattern, status),
            // The live (or editing) workout's exercise cards: every title,
            // and the one showing.
            cardTitles: () => page.$$eval(".exercise-card .exercise-card-title", els => els.map(e => e.textContent)),
            activeTitle: () => page.$eval(".exercise-card.active .exercise-card-title", e => e.textContent),
            // Waits until the card showing is `name` (the page rebuilt after a
            // change), then for it to settle.
            showingExercise: name => page.waitForFunction(n => {
                const title = document.querySelector(".exercise-card.active .exercise-card-title");
                return title && title.textContent === n;
            }, { timeout: 15000 }, name).then(() => settled()),
            // The exercise whose pill is lit (its name), once the page settles.
            async activePill() {
                await page.waitForSelector(".exercise-pill.active");
                await settled();
                return page.$eval(".exercise-pill.active", p => p.getAttribute("aria-label"));
            },
            // A confirm pop-up's question, once it's up.
            async confirmText() {
                await page.waitForSelector(".modal-confirm");
                return page.$eval(".modal-message", e => e.textContent);
            },
            // The open workout's saved sets on the server ("80x5"), [] if none.
            async liveSets() {
                const live = await request("GET", "/sessions/unfinished", token);
                if (!live) return [];
                return (await request("GET", `/sessions/${live.id}/sets`, token)).map(x => `${x.weight}x${x.reps}`);
            },
            // Whether a session is gone from its workout's past sessions.
            async sessionGone(workoutId, sessionId) {
                const page0 = await request("GET", `/workouts/${workoutId}/sessions?page=0`, token);
                return (page0.content || page0).every(x => x.id !== sessionId);
            },
            // The app's address without its #route.
            get base() { return page.url().split("#")[0]; },
            /* Opens the app fresh on hash, as a reload there would (a cold
               start on that page), and waits for it to start up (appStarted).
               started: false where it doesn't check for a workout in
               progress (the set-up screen, no profile yet). */
            async reloadAt(hash, { started = true } = {}) {
                await page.goto(page.url().split("#")[0] + hash, { waitUntil: "domcontentloaded" });
                await page.reload({ waitUntil: "domcontentloaded" });
                if (started) await appStarted(page);
            },
            /* Waits until fn(arg) is true in the page. Gives true, or false
               after `timeout` ms, so a check can report it rather than the
               whole test stopping. */
            waitFor: (fn, arg, { timeout = 10000 } = {}) =>
                page.waitForFunction(fn, { timeout, polling: 50 }, arg).then(() => true, () => false),
            /* The response to the next `method` request whose URL matches
               `pattern`. Start it before the click that sends the request.
               Only that method: a CORS check (OPTIONS) can come first. */
            response: (method, pattern, { timeout = 15000 } = {}) =>
                page.waitForResponse(r => r.request().method() === method && pattern.test(r.url()), { timeout }),
            clock: {
                // Stops the page's clock at the current time (see fakeClock).
                async install() {
                    await page.evaluate(() => sessionStorage.setItem("__testClock", JSON.stringify({ now: Date.now() })));
                    await page.evaluate(fakeClock);
                },
                // Moves it on by ms, running any long timeouts due by then.
                tick: ms => page.evaluate(ms => window.__testClock.tick(ms), ms),
                now: () => page.evaluate(() => Date.now())
            },
            // Windows can briefly lock a just-written image (a preview pane,
            // a virus scan), so a failed save is tried again before giving up.
            async shot(name) {
                if (cssUsage) {
                    try {
                        cssUsage.merge(cssTotal, await cssUsage.usage(page));
                        fs.mkdirSync(CSS_USAGE_DIR, { recursive: true });
                        fs.writeFileSync(path.join(CSS_USAGE_DIR, `${seed.prefix}.json`), JSON.stringify(cssTotal));
                    } catch (e) { /* a page mid-reload: this shot just isn't counted */ }
                }
                for (let tries = 1; ; tries++) {
                    try {
                        return await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
                    } catch (e) {
                        if (tries >= 5 || !/UNKNOWN|EBUSY|EPERM/.test(e.message)) throw e;
                        await wait(500);
                    }
                }
            },
            /* Home, freshly loaded (so the app also has workouts made through
               the API). Waits for the reloaded page's own data: the week line
               and the Bodyweight tile filled. Waiting on the requests instead
               can catch the answer meant for the page before the reload.
               data: false returns as soon as Home is drawn. */
            async openHome({ data = true } = {}) {
                await page.goto(page.url().split("#")[0] + "#/home", { waitUntil: "domcontentloaded" });
                await page.reload({ waitUntil: "domcontentloaded" });
                await page.waitForSelector("#home-day-card");
                if (data) {
                    await page.waitForFunction(() => {
                        const foot = document.getElementById("home-week-foot");
                        const badge = document.getElementById("home-weight-badge");
                        const note = document.getElementById("home-weight-note");
                        return foot && foot.textContent.trim() !== "" && badge && (!badge.hidden || !note.hidden);
                    }, { timeout: 15000 });
                }
                // Sizes are only right once the pixel font is in (a busy
                // machine can measure with the fallback font first).
                await page.evaluate(() => document.fonts.ready);
                // data: false is for looking at Home while it loads, so
                // don't wait for what's still coming; just for it to draw.
                if (data) await settled();
                else await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            },
            /* Only the four tabs have the tab bar: from a page opened from
               one (a summary, an exercise, Settings and its pages…), taps
               its ‹ Back until the bar is there. */
            async backToTabs() {
                for (let i = 0; i < 4; i++) {
                    const back = await page.$(".task-flow .back-link");
                    if (!back || !(await back.isVisible())) break;
                    const route = await page.evaluate(() => location.hash);
                    await back.click();
                    await page.waitForFunction(r => location.hash !== r || !document.querySelector(".task-flow .back-link"), { timeout: 5000 }, route).catch(() => {});
                    await settled();
                }
            },
            // Starts (or resumes) the seeded workout from the Workouts tab.
            async startWorkout() {
                const name = workout.name;
                const selector = `[aria-label="Start ${name}"], [aria-label="Resume ${name}"]`;
                // In a live workout there's no tab bar: ‹ Home first. Just
                // after a reload the app reopens the live workout a moment
                // after it starts: wait for that page rather than catch the
                // tab bar it's about to hide.
                if (await page.evaluate(() => location.hash.startsWith("#/live"))) {
                    await page.waitForSelector("#workout-home-btn", { visible: true });
                }
                const home = await page.$("#workout-home-btn");
                if (home && await home.isVisible()) {
                    await home.click();
                    await page.waitForSelector("#home-greeting");
                }
                // Nor on any page opened from a tab (a summary, an exercise,
                // Settings and its pages…).
                await t.backToTabs();
                const tab = await page.waitForSelector('#bottom-nav [data-tab="workouts"]', { visible: true });
                // The list draws twice (cache, then server): click once the
                // server's list is in, or the click can land on a button
                // that's about to be replaced and do nothing.
                const fresh = untilRequestDone(page, r => r.method() === "GET" && /\/workouts$/.test(r.url()));
                await tab.click();
                await fresh;
                await settled(); // drawn with the server's list
                await page.waitForSelector(selector);
                await page.evaluate(s => document.querySelector(s).click(), selector);
                // The bar (with ⏱) comes first; the exercise cards once
                // last time's sets have loaded.
                await page.waitForSelector("#rest-timer-btn");
                await page.waitForSelector(".exercise-card.active");
            }
        };
        await body(t);
    })().catch(async e => {
        console.log(`FAIL  test stopped: ${e.stack || e.message}`);
        failures++;
        // What was on screen, to tell a slow page from an unexpected one.
        if (page) {
            const seen = await page.evaluate(() => ({
                route: location.hash,
                dialog: (document.querySelector(".modal-message") || {}).textContent || null,
                title: (document.querySelector("h1, h2") || {}).textContent || null
            })).catch(() => null);
            console.log(`      on screen: ${JSON.stringify(seen)}`);
            await page.screenshot({ path: path.join(SHOTS, `FAILED-${seed.prefix}.png`) }).catch(() => {});
        }
    }).finally(async () => {
        if (browser) await browser.close().catch(() => {});
        console.log(failures === 0 ? `\nALL PASS (${checks} checks)` : `\n${failures} FAILED of ${checks}`);
        process.exit(failures === 0 ? 0 : 1);
    });
}

module.exports = { run, toSec, monday, iso, addDays, API, APP };
