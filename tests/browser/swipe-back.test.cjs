/* Swiping (utils/swipeBack.js). On a page with a ‹ Back: rightwards from
   anywhere (the edge or mid-screen); far enough (or a flick) goes back, short
   springs back; leftwards, up/down, or with a dialog open, nothing moves.
   In a live workout it goes Home and leaves the workout running, its
   bottom bar moving with the page. On the four tabs: sideways anywhere
   moves to the tab beside it; past the first or last it gives a little and
   springs back; Home's week strip keeps its own swipe. */
const { run } = require("./harness.cjs");

const pause = ms => new Promise(r => setTimeout(r, ms));

run({ prefix: "swipe", workoutName: "Swipe Day", exercises: 2 }, "#/home", async t => {
    const { page, check } = t;
    /* Touches sent straight to Chrome, one finger each time: Puppeteer's
       touchscreen keeps a finger Chrome cancelled (a scroll, its own
       gesture), which makes every later swipe two-fingered. */
    const cdp = await page.createCDPSession();
    /* Each touch stamped with when the finger was there (at, in ms), as a
       phone's touches are: the speed of a flick then doesn't depend on how
       long the page took to handle the touch before (slow on CI). */
    const touch = (type, x, y, at) => cdp.send("Input.dispatchTouchEvent",
        { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }], timestamp: at / 1000 });

    // A finger from (x0, y) to (x1, y + dy) in steps, `ms` apart.
    const swipe = async (x0, x1, { y = 400, dy = 0, steps = 10, ms = 16, hold } = {}) => {
        const t0 = Date.now();
        await touch("touchStart", x0, y, t0);
        for (let i = 1; i <= steps; i++) {
            await touch("touchMove", x0 + (x1 - x0) * i / steps, y + dy * i / steps, t0 + ms * i);
            await pause(ms);
        }
        if (hold) await hold();
        await touch("touchEnd", 0, 0, Math.max(Date.now(), t0 + ms * steps));
    };
    const moved = () => page.evaluate(() => {
        const s = document.getElementById("app-scroll");
        const r = { left: s.style.left, cls: s.classList.contains("swipe-back"), box: Math.round(s.getBoundingClientRect().left) };
        return r.left !== "" || r.cls || r.box !== 0 ? JSON.stringify(r) : false;
    });
    const hash = () => page.evaluate(() => location.hash);
    const openSettings = async () => {
        await page.click("#home-settings-btn, [aria-label='Settings']");
        await page.waitForSelector("#settings-back-btn");
        await t.settle();
    };

    await page.waitForSelector("#home-day-card");
    await t.settle();

    /* The "nothing moves" swipes are kept short: in the test browser, a
       long sideways swipe the app leaves alone is Chrome's own Back
       through the tab's history (the iPhone app has no such gesture). */
    // Tabs: leftwards to the next one, all the way along.
    const activeTab = () => page.evaluate(() => document.querySelector("#bottom-nav .nav-tab.active")?.dataset.tab);
    const onTab = (name, sel) => page.waitForFunction((n, s) =>
        document.querySelector("#bottom-nav .nav-tab.active")?.dataset.tab === n && !!document.querySelector(s),
        { timeout: 5000 }, name, sel).then(() => true, () => false);
    const left = () => page.evaluate(() => Math.round(document.getElementById("app-scroll").getBoundingClientRect().left));
    // What shows under the swiped page (utils/pageCopies.js).
    const under = () => page.evaluate(() => {
        const wrap = document.querySelector(".swipe-under");
        const root = wrap && wrap.querySelector(".page-ghost")?.shadowRoot;
        return {
            shown: !!wrap,
            placeholder: !!root?.querySelector(".copy-placeholder"),
            title: root?.querySelector(".page-title, h1, h2")?.textContent.trim() || "",
            home: !!root?.querySelector("#home-day-card"),
            workouts: !!root?.querySelector(".workout-row"),
            // Three quarters across: a cross-fade, the new page nearly clear, the old one fading.
            crossFade: Number(getComputedStyle(document.getElementById("app-scroll")).opacity) < 0.9
                && Number(getComputedStyle(wrap.querySelector(".page-ghost")).opacity) > 0.75
        };
    });
    const leftovers = () => page.evaluate(() => document.querySelectorAll(".swipe-under").length);
    let mid = null;
    let during = null;
    let u = null;
    await swipe(330, 40, { y: 560, hold: async () => { during = await left(); u = await under(); await t.shot("swipe-tab-mid"); } });
    check("tabs: the page follows the finger leftwards", during < -250, String(during));
    check("…a tab not seen yet: its placeholder underneath, cross-fading with the page",
        u.shown && u.placeholder && u.title === "Workouts" && u.crossFade, JSON.stringify(u));
    check("…Home → Workouts", await onTab("workouts", ".workout-row"), await activeTab());
    await t.settle();
    check("…nothing left underneath", (await leftovers()) === 0);
    check("…Home's copy saved on the phone", await t.waitFor(() => {
        try { return /home-day-card/.test(JSON.parse(localStorage.getItem("fitness.tabCopy.home")).html); } catch (e) { return false; }
    }));

    // Back to Home and along again: Workouts' own copy underneath now.
    await swipe(60, 330, { y: 600, hold: async () => { u = await under(); } });
    check("rightwards to Home: Home's copy underneath", u.home && !u.placeholder, JSON.stringify(u));
    await onTab("home", "#home-day-card");
    await t.settle();
    await swipe(330, 40, { y: 560, hold: async () => { u = await under(); } });
    check("…and back: Workouts' copy, not the placeholder", u.workouts && !u.placeholder, JSON.stringify(u));
    await onTab("workouts", ".workout-row");
    await t.settle();
    // After a reload the tabs' copies come from the phone.
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await onTab("workouts", ".workout-row");
    await t.settle();
    await swipe(60, 330, { y: 600, hold: async () => { u = await under(); } });
    check("after a reload: Home's saved copy underneath", u.home, JSON.stringify(u));
    await onTab("home", "#home-day-card");
    await t.settle();
    await swipe(330, 40, { y: 560 });
    await onTab("workouts", ".workout-row");
    await t.settle();
    await swipe(330, 40, { y: 600 });
    check("…→ Calendar", await onTab("calendar", ".calendar-grid"), await activeTab());
    await t.settle();
    await swipe(330, 40, { y: 300 });
    check("…→ Exercises", await onTab("exercises", "#library-filter-btn"), await activeTab());
    await t.settle();
    check("…with nothing left moved", !(await moved()));

    // Past the last: gives a little, springs back.
    await swipe(330, 40, { y: 500, hold: async () => { mid = await left(); } });
    await pause(400);
    check("past the last tab: only gives a little", mid < 0 && mid > -80, String(mid));
    check("…and springs back, still on Exercises", (await activeTab()) === "exercises" && !(await moved()));

    // Rightwards: back along the row; a flick is enough.
    await swipe(60, 180, { y: 500, steps: 3, ms: 8 });
    check("rightwards (a flick): back to Calendar", await onTab("calendar", ".calendar-grid"), await activeTab());
    await t.settle();
    await swipe(60, 330, { y: 300 });
    await onTab("workouts", ".workout-row");
    await t.settle();
    await swipe(60, 330, { y: 600 });
    check("…Workouts → Home", await onTab("home", "#home-day-card"), await activeTab());
    await t.settle();

    // Home, rightwards: nothing before it.
    await swipe(60, 330, { y: 560, hold: async () => { mid = await left(); } });
    await pause(400);
    check("Home, rightwards: only gives a little, stays",
        mid > 0 && mid < 80 && (await activeTab()) === "home" && !(await moved()), String(mid));

    // Home's day strip keeps its own swipe: it scrolls the days, not to a tab.
    const strip = () => page.$eval("#home-days", el => ({ left: Math.round(el.scrollLeft),
        picked: el.querySelector(".home-day.selected").dataset.date }));
    const stripBefore = await strip();
    const stripY = await page.$eval("#home-strip", el => { const r = el.getBoundingClientRect(); return Math.round(r.top + r.height / 2); });
    await swipe(330, 60, { y: stripY, hold: async () => { mid = await moved(); } });
    await pause(800);   // (the scroll comes to rest on a day)
    const stripAfter = await strip();
    check("day strip: scrolls on, the pick stays, the page doesn't move",
        !mid && (await activeTab()) === "home" && stripAfter.left > stripBefore.left && stripAfter.picked === stripBefore.picked,
        `${mid} ${JSON.stringify(stripBefore)} → ${JSON.stringify(stripAfter)}`);
    await page.click("#home-today-btn");
    await t.settle();

    // Settings: far enough goes back Home, the page following the finger.
    await openSettings();
    await swipe(4, 300, { hold: async () => { during = await left(); u = await under(); await t.shot("swipe-back-mid"); } });
    check("the page follows the finger", during > 250 && during <= 300, String(during));
    check("…with Home's copy underneath, cross-fading", u.home && u.crossFade, JSON.stringify(u));
    check("let go past a third: back Home", await t.waitFor(() => location.hash === "#/home" && !!document.getElementById("home-day-card")), await hash());
    await t.settle();
    check("…and nothing left moved", !(await moved()) && (await leftovers()) === 0);

    // Short and slow: springs back, stays.
    await openSettings();
    await swipe(4, 80, { steps: 8, ms: 40 });
    await pause(400);
    check("short and slow: springs back, stays on Settings", (await hash()) === "#/settings" && !(await moved()), await hash());

    // A quick flick, short: goes back.
    await swipe(4, 110, { steps: 3, ms: 8 });
    check("a quick flick goes back too", await t.waitFor(() => location.hash === "#/home"), await hash());
    await t.settle();

    // From the middle of the screen (a right thumb doesn't reach the edge): goes back too.
    await openSettings();
    await swipe(200, 380, { hold: async () => { mid = await left(); } });
    check("starting mid-screen: the page follows the finger", mid > 150, String(mid));
    check("…and goes back", await t.waitFor(() => location.hash === "#/home" && !!document.getElementById("home-day-card")), await hash());
    await t.settle();

    // Leftwards on a page with ‹ Back: nothing.
    await openSettings();
    await swipe(300, 220, { hold: async () => { mid = await moved(); } });
    await pause(300);
    check("leftwards: nothing", !mid && (await hash()) === "#/settings" && !(await moved()), (await hash()) + " " + mid);

    // A dialog over the page: nothing.
    await t.tap("#settings-logout-btn");
    await page.waitForSelector(".modal-confirm");
    await swipe(4, 90, { hold: async () => { mid = await moved(); } });
    await pause(300);
    check("with a dialog open: nothing", !mid && (await hash()) === "#/settings" && !!(await page.$(".modal-overlay")) && !(await moved()));
    await page.click(".modal-cancel");
    await page.waitForFunction(() => !document.querySelector(".modal-overlay"));

    // Two levels: Timers → Settings → Home.
    await t.tap("#settings-rest-btn");
    await page.waitForSelector("#rest-back-btn");
    await t.settle();
    await swipe(4, 300);
    check("Timers: back to Settings", await t.waitFor(() => location.hash === "#/settings" && !!document.getElementById("settings-back-btn")), await hash());
    await t.settle();
    await swipe(4, 300);
    check("…then Settings: back Home", await t.waitFor(() => location.hash === "#/home"), await hash());
    await t.settle();

    // The live workout: its bottom bar moves with the page; it goes Home
    // and the workout keeps running.
    await t.startWorkout();
    await t.settle();
    let bar = null;
    await swipe(4, 300, { hold: async () => { bar = await page.evaluate(() => Math.round(document.getElementById("exercise-nav-row").getBoundingClientRect().left)); } });
    check("live workout: its bottom bar moves with the page", bar > 250, String(bar));
    check("…goes Home", await t.waitFor(() => location.hash === "#/home" && !!document.getElementById("home-day-card")), await hash());
    await t.settle();
    check("…with the workout still running (Resume)", await t.waitFor(() => /Resume/.test(document.getElementById("home-day-card").textContent)));
    check("…and nothing left moved", !(await moved()));

    // Mostly up from the edge: a scroll, not a swipe.
    await t.tap("#home-settings-btn");
    await page.waitForSelector("#settings-back-btn");
    await t.settle();
    await swipe(4, 30, { dy: -200, hold: async () => { mid = await moved(); } });
    await pause(300);
    check("mostly up: a scroll, not a swipe", !mid && (await hash()) === "#/settings" && !(await moved()));
});
