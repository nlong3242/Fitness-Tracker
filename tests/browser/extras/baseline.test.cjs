/* Not a test (npm test only runs *.test.cjs in tests/browser itself).
   The refactor's "nothing changed" check (Refactor Plan.md, Phase 0).

   Seeds the same account every time (every log type, a one-sided
   exercise, RIR, schedules, bodyweight, steps), then opens every main
   screen and saves, for each one, into BASELINE_OUT:
     <screen>.png      what it looks like (top, and bottom if it scrolls)
     <screen>.txt      every text on it, in order
     <screen>.css.txt  every element's computed look (and ::before/::after)
   plus api/*.json, the backend's answers to every GET, with the times of
   day blanked (they differ between runs).

   Run it on two trees on the same day and compare the folders with
   extras/baseline-compare.cjs; extras/baseline-both.cjs does both. */
const fs = require("fs");
const path = require("path");
const { run } = require("./harness.cjs");
const { installHealthStub, dayIso } = require("./healthStub.cjs");
// CSS_USAGE=1: also note which CSS declarations do anything (cssUsage.cjs),
// written to css-usage.json for css-prune.cjs.
const cssUsage = process.env.CSS_USAGE ? require("./extras/cssUsage.cjs") : null;
const cssTotal = {};

const OUT = process.env.BASELINE_OUT;
if (!OUT) throw new Error("Set BASELINE_OUT to the folder to write to.");
fs.mkdirSync(path.join(OUT, "api"), { recursive: true });

const STYLE_PROPS = ["display", "position", "top", "right", "bottom", "left", "width", "height",
    "min-width", "max-width", "min-height", "max-height",
    "margin-top", "margin-right", "margin-bottom", "margin-left",
    "padding-top", "padding-right", "padding-bottom", "padding-left",
    "border-top", "border-right", "border-bottom", "border-left", "border-radius", "outline",
    "background-color", "background-image", "color", "opacity", "box-shadow", "filter", "transform",
    "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing",
    "text-align", "text-transform", "text-decoration-line", "white-space", "text-overflow",
    "z-index", "overflow-x", "overflow-y", "visibility", "pointer-events", "cursor",
    "flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "flex-basis", "align-items",
    "align-self", "justify-content", "gap", "order", "grid-template-columns", "grid-template-rows",
    "grid-column", "grid-row", "object-fit", "content", "transition-property", "animation-name",
    "-webkit-tap-highlight-color", "user-select", "fill", "stroke", "stroke-width"];

// Text that changes between runs on its own: the account's email, times of
// day, the live stopwatch.
const MASK = [
    [/[a-z]+\d+@test\.dev/g, "EMAIL@test.dev"],
    [/\b\d{1,2}:\d\d\s?(AM|PM|am|pm)\b/g, "HH:MM"],
    [/\b\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?/g, m => m.slice(0, 10) + "T--:--"]
];
const mask = s => MASK.reduce((acc, [re, to]) => acc.replace(re, to), s);
const sortKeys = v => Array.isArray(v) ? v.map(sortKeys)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])])) : v;

run({ prefix: "baseline", workoutName: "Mixed Day", exercises: 1, restSeconds: 90 }, "#/home", async t => {
    const { page, workout } = t;
    const today = dayIso(0);

    // ---- Seed --------------------------------------------------------------
    const all = await t.api("GET", "/exercises");
    const byName = (a, b) => a.name.localeCompare(b.name);
    const pick = (type, unilateral = false) => all.filter(e => (e.logType || "WEIGHT_REPS") === type && !!e.unilateral === unilateral)
        .sort(byName)[0];
    const extra = [pick("REPS"), pick("TIME"), pick("DISTANCE_TIME"), pick("WEIGHT_DISTANCE"), pick("WEIGHT_TIME"),
        pick("WEIGHT_REPS", true)];
    for (const e of extra) await t.api("POST", `/workouts/${workout.id}/exercises/${e.id}/link`);
    const ex = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const setsFor = {
        WEIGHT_REPS: [{ weight: 80, reps: 5, rir: 2 }, { weight: 82.5, reps: 4 }, { weight: 85, reps: 3, rir: 0 }],
        REPS: [{ reps: 15, rir: 3 }, { reps: 12 }],
        TIME: [{ durationSeconds: 60 }, { durationSeconds: 95 }],
        DISTANCE_TIME: [{ durationSeconds: 1500, distanceKm: 5.2 }, { durationSeconds: 600 }],
        WEIGHT_DISTANCE: [{ weight: 40, distanceKm: 0.05, durationSeconds: 45 }, { weight: 50, distanceKm: 0.03 }],
        WEIGHT_TIME: [{ weight: 20, durationSeconds: 40 }, { durationSeconds: 30 }]
    };
    const logAll = async sessionId => {
        for (const e of ex) {
            const sets = setsFor[e.logType || "WEIGHT_REPS"];
            for (const s of sets) {
                if (e.unilateral) {
                    for (const side of ["RIGHT", "LEFT"]) await t.api("POST", `/sessions/${sessionId}/sets?exerciseId=${e.id}`, { ...s, side });
                } else await t.api("POST", `/sessions/${sessionId}/sets?exerciseId=${e.id}`, s);
            }
        }
    };
    // Started ten minutes ago, so its length reads "10 min" however long
    // the seeding takes (a second either side of a minute changed the text).
    const done = await t.api("POST", `/workouts/${workout.id}/sessions`,
        { startedAt: new Date(Date.now() - 10 * 60000).toISOString() });
    await logAll(done.id);
    await t.api("POST", `/sessions/${done.id}/finish`);

    // Leg Day: repeats on today's weekday and three days on; some history.
    const legs = all.filter(e => e.category === "LEGS" && (e.logType || "WEIGHT_REPS") === "WEIGHT_REPS" && !e.unilateral)
        .sort(byName).slice(0, 3);
    const leg = await t.api("POST", "/workouts", { name: "Leg Day" });
    for (const e of legs) await t.api("POST", `/workouts/${leg.id}/exercises/${e.id}/link`);
    const bit = n => 1 << ((new Date(Date.now() + n * 86400000).getDay() + 6) % 7);
    await t.api("PUT", `/workouts/${leg.id}/repeat?today=${today}`, { weekdays: bit(1) | bit(4) });
    await t.api("POST", "/scheduled-workouts", { date: dayIso(-7), workoutId: leg.id, status: "COMPLETED" });
    await t.api("POST", "/scheduled-workouts", { date: dayIso(-3), workoutId: leg.id, status: "SKIPPED" });
    await t.api("POST", "/scheduled-workouts", { date: dayIso(2), workoutId: workout.id });
    for (const [d, kg] of [[-6, 74.2], [-3, 73.8], [0, 73.5]]) await t.api("PUT", `/bodyweight/${dayIso(d)}`, { weightKg: kg });

    // ---- The API's answers ---------------------------------------------------
    // A workout's length (a session, or a week day's entry; not a set's) in
    // whole minutes: its seconds depend on how long the seeding took.
    const wholeMinutes = v => {
        if (Array.isArray(v)) return v.map(wholeMinutes);
        if (!v || typeof v !== "object") return v;
        const o = {};
        for (const [k, x] of Object.entries(v)) {
            o[k] = k === "durationSeconds" && ("finished" in v || ("sets" in v && "workoutId" in v)) && typeof x === "number"
                ? `${Math.floor(x / 60)} min` : wholeMinutes(x);
        }
        return o;
    };
    const exIds = ex.map(e => e.id);
    const gets = {
        "auth-me": "/auth/me", profile: "/profile", "step-goals": "/profile/step-goals",
        bodyweight: "/bodyweight", "bodyweight-summary": "/bodyweight/summary",
        exercises: "/exercises", workouts: "/workouts", "workout-exercises": `/workouts/${workout.id}/exercises`,
        "workout-sessions": `/workouts/${workout.id}/sessions`, "workout-history-count": `/workouts/${workout.id}/history/count`,
        "workout-repeat": `/workouts/${leg.id}/repeat`, "start-data": `/workouts/${workout.id}/start-data`,
        "sessions-unfinished": "/sessions/unfinished", "sessions-overview": "/sessions/overview",
        "sessions-week": `/sessions/week?weekStart=${dayIso(-((new Date().getDay() + 6) % 7))}`,
        session: `/sessions/${done.id}`, "session-sets": `/sessions/${done.id}/sets`,
        "session-exercises": `/sessions/${done.id}/exercises`,
        "previous-totals": `/workouts/${workout.id}/sessions/${done.id}/previous-totals`,
        scheduled: `/scheduled-workouts?from=${dayIso(-30)}&to=${dayIso(30)}`,
        "scheduled-by-date": `/scheduled-workouts/by-date/${today}`
    };
    for (const id of exIds) {
        gets[`exercise-${id}`] = `/exercises/${id}`;
        gets[`exercise-${id}-history`] = `/exercises/${id}/history`;
        gets[`exercise-${id}-history-count`] = `/exercises/${id}/history/count`;
        gets[`exercise-${id}-last-done`] = `/exercises/${id}/last-done`;
        gets[`exercise-${id}-last-sets`] = `/workouts/${workout.id}/exercises/${id}/last-sets`;
    }
    for (const [name, url] of Object.entries(gets)) {
        let body;
        try { body = await t.api("GET", url); } catch (e) { body = { error: String(e.message || e) }; }
        fs.writeFileSync(path.join(OUT, "api", `${name}.json`), mask(JSON.stringify(sortKeys(wholeMinutes(body)), null, 1)) + "\n");
    }

    // ---- The screens -----------------------------------------------------------
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    const steps = {};
    [8200, 7400, 9100, 11800, 6900, 5400, 10300].forEach((n, i) => { steps[dayIso(-(i + 1))] = n; });
    steps[today] = 6379;
    await installHealthStub(page, { steps, asked: true });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.evaluate(() => document.fonts.ready);
    const STILL = "* { transition: none !important; animation: none !important; caret-color: transparent !important; }";

    /* The same picture twice in a row (up to 5 tries), then saved: Chrome
       draws a scaled-down image fast first and sharpens it a moment later,
       after every wait above (the login logo's corners differed now and
       then between two runs of the same code). */
    async function stableShot(file) {
        let last = await page.screenshot();
        for (let i = 0; i < 4; i++) {
            await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            const next = await page.screenshot();
            if (Buffer.compare(Buffer.from(last), Buffer.from(next)) === 0) break;
            last = next;
        }
        fs.writeFileSync(file, last);
    }

    async function capture(name) {
        await t.settle();
        if (cssUsage) cssUsage.merge(cssTotal, await cssUsage.usage(page));
        // Opening animations run to their end first (the rest panel's edge
        // was caught mid-slide); endless ones (spinners) aren't waited for.
        await page.evaluate(() => Promise.race([
            Promise.all(document.getAnimations()
                .filter(a => Number.isFinite(a.effect && a.effect.getComputedTiming().endTime))
                .map(a => a.finished.catch(() => {}))),
            new Promise(r => setTimeout(r, 900))   // under 1 s: the test clock holds longer ones
        ]));
        await page.addStyleTag({ content: STILL });
        // Pictures fully decoded (the login logo's corners differed by a
        // few pixels between two runs of the same code).
        await page.evaluate(() => Promise.all([...document.images].map(i => i.decode().catch(() => {}))));
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        // Real time passing (the live stopwatch, how long the workout took
        // on the summary): blanked in the picture and text.
        await page.evaluate(() => document.querySelectorAll(".workout-stopwatch-time, #workout-stopwatch .time, [data-stopwatch], .summary-length-time")
            .forEach(el => { el.textContent = "0:00"; }));
        // The test account's email (new each run), as MASK does for the text.
        await page.evaluate(() => {
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                if (/[a-z]+\d+@test\.dev/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/[a-z]+\d+@test\.dev/g, "EMAIL@test.dev");
            }
        });
        await stableShot(path.join(OUT, `${name}.png`));
        const scroller = await page.$("#app-scroll");
        const tall = scroller && await scroller.evaluate(s => s.scrollHeight > s.clientHeight + 4);
        if (tall) {
            await scroller.evaluate(s => { s.scrollTop = s.scrollHeight; });
            await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            await stableShot(path.join(OUT, `${name}-bottom.png`));
            await scroller.evaluate(s => { s.scrollTop = 0; });
        }
        const text = await page.evaluate(() => document.body.innerText);
        fs.writeFileSync(path.join(OUT, `${name}.txt`), mask(text) + "\n");
        const css = await page.evaluate(props => {
            const lines = [];
            const label = el => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "")
                + [...el.classList].map(c => "." + c).join("");
            const walk = (el, at) => {
                const look = (cs, extra) => props.map(p => `${p}:${cs.getPropertyValue(p)}`).join("; ");
                lines.push(`${at}\t${look(getComputedStyle(el))}`);
                for (const pseudo of ["::before", "::after"]) {
                    const cs = getComputedStyle(el, pseudo);
                    if (cs.content && cs.content !== "none" && cs.content !== "normal") lines.push(`${at}${pseudo}\t${look(cs)}`);
                }
                [...el.children].forEach((c, i) => walk(c, `${at} > ${i}:${label(c)}`));
            };
            walk(document.body, "body");
            return lines.join("\n");
        }, STYLE_PROPS);
        fs.writeFileSync(path.join(OUT, `${name}.css.txt`), mask(css) + "\n");
    }
    // Each screen from a reload: the app reads the hash only when it starts
    // (no hashchange listener), so setting it alone left every screen
    // showing Home (Refactor Plan 2, Q1-01). A screen that still reads like
    // Home stops the run.
    let homeText = null;
    async function open(name, hash) {
        await reopen(hash);
        const text = await page.evaluate(() => document.body.innerText);
        if (name === "home") homeText = text;
        else if (text === homeText) throw new Error(`${name} (${hash}) shows Home: it never opened`);
        await capture(name);
    }

    const sessionDate = today;
    const [first] = exIds;
    const screens = [
        ["home", "#/home"],
        ["calendar-month", `#/calendar/${today.slice(0, 7)}`],
        ["calendar-day", `#/calendar/${today}`],
        ["calendar-session", `#/calendar/${today}/sessions/${done.id}?workout=${workout.id}`],
        ["workouts", "#/workouts"],
        ["workout-overview", `#/workouts/${workout.id}`],
        ["workout-overview-leg", `#/workouts/${leg.id}`],
        ["workout-sessions", `#/workouts/${workout.id}/sessions`],
        ["workout-session", `#/workouts/${workout.id}/sessions/${done.id}?date=${sessionDate}`],
        ["workout-session-edit", `#/workouts/${workout.id}/sessions/${done.id}/edit?date=${sessionDate}&exercise=${first}`],
        ...exIds.flatMap((id, i) => [
            [`workout-exercise-${i}`, `#/workouts/${workout.id}/exercises/${id}`],
            [`workout-exercise-${i}-history`, `#/workouts/${workout.id}/exercises/${id}/history`]
        ]),
        ["workout-exercise-0-edit", `#/workouts/${workout.id}/exercises/${first}/edit`],
        ["library", "#/exercises"],
        ["library-exercise", `#/exercises/${first}`],
        ["library-exercise-history", `#/exercises/${first}/history`],
        ["bodyweight", "#/bodyweight"],
        ["steps", "#/steps"],
        ["steps-trends", "#/steps/trends"],
        ["settings", "#/settings"],
        ["settings-profile", "#/settings/profile"],
        ["settings-rest", "#/settings/rest"],
        ["settings-password", "#/settings/password"],
        ["settings-delete-account", "#/settings/delete-account"],
        ["settings-focus", "#/settings/focus"],
        ["settings-permissions", "#/settings/permissions"],
        ["settings-privacy", "#/settings/privacy"]
    ];
    for (const [name, hash] of screens) await open(name, hash);

    // Pop-ups, sheets and menus (each closed by reloading the page).
    async function reopen(hash) {
        await page.evaluate(h => { location.hash = h; }, hash);
        await page.reload({ waitUntil: "domcontentloaded" });
        await t.appStarted();
        await t.settle();
    }
    await reopen("#/workouts");
    await page.waitForSelector(".workout-row .more-btn");
    await page.evaluate(() => document.querySelector(".workout-row .more-btn").click());
    await page.waitForSelector(".action-menu-item");
    await capture("menu-workout");
    await reopen("#/exercises");
    await page.waitForSelector("#library-filter-btn");
    await page.click("#library-filter-btn");
    await page.waitForSelector(".sheet-backdrop.open");
    await capture("sheet-filter");
    await reopen(`#/calendar/${today}`);
    await page.waitForSelector("#day-add");
    await t.tap("#day-add");
    await page.waitForSelector(".sheet-backdrop.open .sch-sheet");
    await capture("sheet-plan");
    // Create Workout with two ticked, then the picked ones' sheet; Steps'
    // goal sheet (Refactor Plan 2, Phase 3: the sheets and pills).
    await reopen("#/workouts");
    await page.click("#workouts-create-btn");
    await page.waitForSelector("#cw-library .picker-select-row");
    await page.evaluate(() => [...document.querySelectorAll("#cw-library .picker-select-row")].slice(0, 2).forEach(r => r.click()));
    await t.waitFor(() => {
        const d = document.getElementById("cw-dock");
        return d.classList.contains("shown") && getComputedStyle(d).transform === "none";
    });
    await capture("create-workout");
    await page.click("#cw-up");
    await page.waitForSelector(".sheet-backdrop.open #cw-picked-list li");
    await capture("sheet-picked");
    await reopen("#/steps");
    await page.waitForSelector("#steps-edit-goal");
    await page.click("#steps-edit-goal");
    await page.waitForSelector(".sheet-backdrop.open .steps-goal-sheet");
    await capture("sheet-steps-goal");

    // The live workout: every exercise's page (last time's numbers as
    // hints), the review and the summary.
    await reopen("#/workouts");   // a hash change alone doesn't leave the page (Q1-01)
    await t.startWorkout();
    await t.clock.install();
    for (let i = 0; i < ex.length; i++) {
        await t.goToPill(i + 1);
        await capture(`live-${i}`);
    }
    await t.goToPill(1);
    await t.logSet(80, 5);
    await capture("live-0-logged");
    await page.click("#rest-timer-btn");
    await capture("live-rest-panel");
    await page.click("#rest-timer-btn");
    // The workout's ⋮, Discard's confirm (cancelled), Add exercise's picker.
    await page.click(".workout-title-row .more-btn");
    await page.waitForSelector(".action-menu-item");
    await capture("live-menu");
    await t.tap(".action-menu-item.danger:last-child");
    await page.waitForSelector(".modal-confirm");
    await capture("modal-discard");
    await page.click(".modal-cancel");
    await page.waitForFunction(() => !document.querySelector(".modal-confirm"));
    await page.click(".workout-title-row .more-btn");
    await page.waitForSelector(".action-menu-item");
    await t.tap(".action-menu-item:first-child");
    await page.waitForSelector("#picker-list .picker-checkbox");
    await capture("picker");
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#workout-home-btn", { visible: true });
    await page.waitForSelector(".exercise-card.active");
    // The timed exercise's set timer, ready (closed by reloading).
    for (let i = 0; i < ex.length && !(await page.$(".exercise-card.active .time-set-btn")); i++) await t.goToPill(i + 1);
    await page.click(".exercise-card.active .time-set-btn");
    await page.waitForSelector(".sheet-backdrop.open .st-sheet");
    await capture("sheet-set-timer");
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#workout-home-btn", { visible: true });
    await page.waitForSelector(".exercise-card.active");
    await t.toReview();
    await capture("finish-review");
    await page.click("#summary-finish-btn");
    await page.waitForSelector(".summary-exercise-card");
    await capture("summary");

    // ---- Set videos (the iPhone app, with the stand-in SetVideo plugin) and
    // the last-done chip (Refactor Plan 2, Phase 0) ----------------------------
    // An exercise Mixed Day has never had, done in another workout: linked
    // now, its card shows "Other Day · <date>" in the next live workout.
    const elsewhereEx = legs[0];
    const other = await t.api("POST", "/workouts", { name: "Other Day" });
    await t.api("POST", `/workouts/${other.id}/exercises/${elsewhereEx.id}/link`);
    const otherSession = await t.api("POST", `/workouts/${other.id}/sessions`, {});
    await t.api("POST", `/sessions/${otherSession.id}/sets?exerciseId=${elsewhereEx.id}`, { weight: 60, reps: 8 });
    await t.api("POST", `/sessions/${otherSession.id}/finish`);
    await t.api("POST", `/workouts/${workout.id}/exercises/${elsewhereEx.id}/link`);
    // Videos on the first exercise's first two sets of the seeded time.
    const me = await t.api("GET", "/auth/me");
    const firstSets = (await t.api("GET", `/sessions/${done.id}/sets`)).filter(s => s.exerciseId === first).sort((a, b) => a.id - b.id);
    const filmed = firstSets.slice(0, 2).map(s => s.id);
    const writeApi = (name, body) => fs.writeFileSync(path.join(OUT, "api", `${name}.json`),
        mask(JSON.stringify(sortKeys(wholeMinutes(body)), null, 1)) + "\n");
    writeApi("set-videos", await t.api("GET", "/set-videos"));
    writeApi("last-videos", await t.api("POST", `/workouts/${workout.id}/last-videos`,
        { exerciseIds: [...exIds, elsewhereEx.id], setIds: filmed, beforeSessionId: null }));
    await installHealthStub(page, { steps, asked: true,
        video: { videos: Object.fromEntries(filmed.map(id => [`a${me.id}-${id}`, 1000])) } });
    await reopen("#/settings/videos");
    await capture("video-settings");
    // Each from a reload, waiting for its own filmed set: a hash change
    // from Settings › Set videos left that page showing.
    await reopen(`#/workouts/${workout.id}/exercises/${first}/history`);
    await page.waitForSelector(`.exh-set.has-video[data-set-id="${filmed[0]}"]`);
    await capture("video-history");
    await reopen(`#/workouts/${workout.id}/sessions/${done.id}?date=${sessionDate}`);
    const more = `.summary-set-num[data-set-id="${filmed[0]}"] ~ .summary-set-more`;
    await page.waitForSelector(more);
    await capture("video-session");
    await page.evaluate(sel => document.querySelector(sel).click(), more);
    await page.waitForSelector(".action-menu-item");
    await capture("video-summary-menu");
    // Set 3 backed up from another phone only: the hollow camera.
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" };
    t.setOnRequest(function(req, url) {
        if (new URL(url).pathname !== "/set-videos") return false;
        if (req.method() === "OPTIONS") { req.respond({ status: 204, headers: cors }); return true; }
        req.respond({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({
            videos: [{ setId: firstSets[2].id, bytes: 3000, durationSeconds: 30, uploadedAt: "2026-12-07T10:00:00Z" }],
            totalBytes: 3000, capBytes: 3e9, available: true }) });
        return true;
    });
    await reopen(`#/workouts/${workout.id}/sessions/${done.id}?date=${sessionDate}`);
    await page.waitForSelector(`.summary-set-num.video-remote[data-set-id="${firstSets[2].id}"]`);
    await capture("video-session-remote");
    t.setOnRequest(null);
    await reopen(`#/workouts/${workout.id}/sessions/${done.id}?date=${sessionDate}`);
    // The Lock Screen card's answer: its fields and their kinds (the key
    // itself is new each time).
    const card = await t.api("POST", "/live-card");
    writeApi("live-card", Object.fromEntries(Object.entries(card).map(([k, v]) => [k, typeof v])));
    // The live workout: last time's videos (faint badges) and a row's ⋮.
    await reopen("#/workouts");   // a hash change alone doesn't leave the page (Q1-01)
    await t.startWorkout();
    await page.waitForFunction(() => document.querySelectorAll(".exercise-card.active .set-input-num.last-video").length > 0,
        { timeout: 10000 }).catch(() => {});
    await capture("video-live-rows");
    await page.evaluate(() => document.querySelector(".exercise-card.active .set-input-more").click());
    await page.waitForSelector(".action-menu-item");
    await capture("video-row-menu");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector(".action-menu-item"));
    await t.goToPill(ex.length + 1);
    await capture("live-last-done-chip");

    // Logged out (having logged in before, so Log in first), Create an
    // account's first page, and the welcome.
    await page.evaluate(() => { localStorage.removeItem("fitness.authToken"); location.hash = ""; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#auth-password");
    await page.evaluate(() => document.fonts.ready);
    await capture("login");
    await page.click("#onb-to-signup");
    await page.waitForFunction(() => !document.getElementById("auth-password"));
    await capture("signup-privacy");
    await page.click("#onb-back");
    await page.waitForSelector("#auth-password");
    await page.click("#onb-back");
    await page.waitForSelector("#onb-start");
    await capture("welcome");
    if (cssUsage) fs.writeFileSync(path.join(OUT, "css-usage.json"), JSON.stringify(cssTotal));
    t.check("baseline written", true, OUT);
});
