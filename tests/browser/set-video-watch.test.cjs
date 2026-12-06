/* Set videos where sets are shown read-only, with the stand-in SetVideo
   plugin (healthStub.cjs, video):
   - a workout's summary (views/summary.js): a ⋮ at the end of each set's
     row, as on the set-logging page but with only the video's items
     (Record / Choose; Play / Share / Replace / Delete video) and Delete
     set; the camera badge on a filmed set's number; a tap anywhere else
     on a row still opens the workout for editing, filmed or not;
   - Delete set there always asks (naming the set, and its video), then
     the summary is drawn again; a workout's only set takes the workout;
   - an exercise's History (components/filmedSets.js): a filmed set's chip
     has a camera; a tap plays it (the page stays), elsewhere on the
     session still opens it;
   - in a browser: no ⋮, no marks, taps as before. */
const { run } = require("./harness.cjs");
const { installHealthStub } = require("./healthStub.cjs");

run({ prefix: "setvideowatch", workoutName: "Watch Day", exercises: 2 }, "#/workouts", async t => {
    const { page, check, workout } = t;
    const [bench, second] = await t.api("GET", `/workouts/${workout.id}/exercises`);
    const me = await t.api("GET", "/auth/me");
    const K = n => `a${me.id}-${n}`;
    const set = { weight: 80, reps: 5 };
    const s = await t.finishedSession(workout.id, [[bench, set], [bench, { weight: 82.5, reps: 5 }], [bench, { weight: 85, reps: 3 }],
        [second, second.logType === "REPS" ? { reps: 10 } : { weight: 40, reps: 10 }]]);
    const [s1, s2, s3] = (await t.api("GET", `/sessions/${s.id}/sets`)).map(x => x.id);
    const summaryHash = `#/workouts/${workout.id}/sessions/${s.id}?date=${s.date}`;
    const historyHash = `#/exercises/${bench.id}/history`;
    const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const played = () => page.evaluate(() => (window.__videoStub && window.__videoStub.played) || []);
    const ROW = id => `.summary-set-num[data-set-id="${id}"]`;   // a set's number
    const CHIP = id => `.exh-set[data-set-id="${id}"]`;
    const marked = sel => page.$$eval(sel, els => els.map(e => e.classList.contains("has-video")));
    const openSummary = async () => {
        await t.reloadAt(summaryHash);
        await page.waitForSelector(ROW(s1));
        await t.settle();
    };
    const openHistory = async () => {
        await t.reloadAt(historyHash);
        await page.waitForSelector(CHIP(s1));
        await t.settle();
    };

    const more = id => page.$(`${ROW(id)} ~ .summary-set-more`);
    async function menu(id) {
        await (await more(id)).click();
        await page.waitForSelector(".action-menu-item");
        return page.$$eval(".action-menu-item", items => items.map(i => i.textContent));
    }
    async function choose(label) {
        await page.$$eval(".action-menu-item", (items, label) => items.find(i => i.textContent === label).click(), label);
        await t.settle();
    }
    const videos = () => page.evaluate(() => ({ ...((window.__videoStub && window.__videoStub.videos) || {}) }));

    // --- A browser: no ⋮, nothing marked ---
    await openSummary();
    check("browser: no ⋮ on the summary's sets, none marked",
        !(await page.$(".summary-set-more")) && eq(await marked(".summary-set-num[data-set-id]"), [false, false, false, false]),
        JSON.stringify(await marked(".summary-set-num[data-set-id]")));

    // --- The app: the summary ---
    await installHealthStub(page, { video: { videos: { [K(s1)]: 100, [K(s3)]: 100 } } });
    await openSummary();
    await t.waitFor(sel => !!document.querySelector(sel), ROW(s1) + ".has-video");
    const layout = await page.$$eval(".summary-exercise-card", cards => cards.map(card => {
        const rows = [...card.querySelectorAll(".summary-set-header, .summary-set-row")];
        const right = el => Math.round(el.getBoundingClientRect().right);
        return { mores: card.querySelectorAll(".summary-set-more").length,
            sameColumns: rows.every(r => getComputedStyle(r).gridTemplateColumns === getComputedStyle(rows[0]).gridTemplateColumns),
            inCard: [...card.querySelectorAll(".summary-set-more")].every(m => right(m) <= right(card)),
            rowHeight: Math.round(rows[1].getBoundingClientRect().height) };
    }));
    check("summary: a ⋮ on every set's row, the columns lined up, inside the card",
        layout[0].mores === 3 && layout[1].mores === 1 && layout.every(l => l.sameColumns && l.inCard), JSON.stringify(layout));
    check("summary: the filmed sets (1 and 3) have the camera badge",
        eq(await marked(`${ROW(s1)}, ${ROW(s2)}, ${ROW(s3)}`), [true, false, true]), JSON.stringify(await marked(`${ROW(s1)}, ${ROW(s2)}, ${ROW(s3)}`)));
    const badge = await page.$eval(`${ROW(s1)} span`, e => {
        const after = getComputedStyle(e, "::after");
        return { content: after.content, width: after.width, image: after.backgroundImage.startsWith("url(") };
    });
    check("…on the number", badge.content !== "none" && badge.width === "17px" && badge.image, JSON.stringify(badge));
    await t.shot("set-video-watch-01-summary");

    let labels = await menu(s1);
    check("⋮ on a filmed set: Play, Share, Replace, Delete video, Delete set",
        eq(labels, ["Play video", "Share video", "Replace video", "Delete video", "Delete set"]), JSON.stringify(labels));
    await t.shot("set-video-watch-02-summary-menu");
    await choose("Play video");
    check("…Play: full screen; the summary stays",
        eq(await played(), [K(s1)]) && page.url().endsWith(summaryHash) && !(await page.$("#edit-session-back-btn")), JSON.stringify(await played()));
    const shareDay = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
    await menu(s1);
    await choose("Share video");
    const sharedName = await page.evaluate(() => window.__videoStub.sharedNames);
    check("…Share: named for the exercise, set and the workout's day, not the key",
        eq(sharedName, [`${bench.name} - Set 1 - ${shareDay(s.date)}`]), JSON.stringify(sharedName));

    await page.evaluate(() => { window.__videoStub.bytes = 4321; });
    await menu(s1);
    await choose("Replace video");
    await page.waitForSelector(".modal-overlay");
    await page.$$eval(".modal-overlay button", bs => bs.find(b => b.textContent === "Choose one").click());
    await t.settle();
    check("…Replace: the chosen one in its place, from the summary", (await videos())[K(s1)] === 4321, JSON.stringify(await videos()));

    labels = await menu(s2);
    check("⋮ on a set with none: Record, Choose, Delete set", eq(labels, ["Record video", "Choose video", "Delete set"]), JSON.stringify(labels));
    await choose("Record video");
    check("…Record: kept under the set, badged", K(s2) in (await videos()) && (await marked(ROW(s2)))[0], JSON.stringify(await videos()));

    await menu(s3);
    await choose("Delete video");
    await page.waitForSelector(".modal-confirm");
    await page.click(".modal-confirm");
    await t.settle();
    check("…Delete video (asked first): gone, the badge too", !(K(s3) in (await videos())) && !(await marked(ROW(s3)))[0], JSON.stringify(await videos()));
    check("…none of it opened the editing page", page.url().endsWith(summaryHash) && !(await page.$("#edit-session-back-btn")));

    await page.click(ROW(s1) + " span");
    await page.waitForSelector("#edit-session-back-btn");
    check("a tap on a filmed set's number (not the ⋮) opens the workout to edit, as every row does",
        eq(await played(), [K(s1)]), JSON.stringify(await played()));

    // --- History (sets 1 and 2 filmed now, 3 not) ---
    await openHistory();
    await t.waitFor(sel => !!document.querySelector(sel), CHIP(s1) + ".has-video");
    check("History: the filmed sets' chips are marked",
        eq(await marked(`${CHIP(s1)}, ${CHIP(s2)}, ${CHIP(s3)}`), [true, true, false]), JSON.stringify(await marked(`${CHIP(s1)}, ${CHIP(s2)}, ${CHIP(s3)}`)));
    const cam = await page.$eval(CHIP(s2), e => {
        const after = getComputedStyle(e, "::after"), chip = e.getBoundingClientRect();
        return { content: after.content, width: after.width, oneLine: chip.height < 44, tall: chip.height >= 32 };
    });
    check("…a small camera at the chip's end, the chip on one line and easy to tap",
        cam.content !== "none" && cam.width === "18px" && cam.oneLine && cam.tall, JSON.stringify(cam));
    // As drawn: the "k" of "kg" starts a space's width after the number ends.
    const spaced = await page.$$eval(".exh-set", cs => cs.map(c => {
        const unit = c.querySelector(".exh-unit");
        const num = document.createRange(), k = document.createRange();
        num.selectNodeContents(unit.previousSibling);
        const text = unit.firstChild;
        k.setStart(text, text.data.indexOf("k"));
        k.setEnd(text, text.data.indexOf("k") + 1);
        return Math.round(k.getBoundingClientRect().left - num.getBoundingClientRect().right);
    }));
    check("…the chips keep their spaces (\"85 kg × 3\", not \"85kg\")", spaced.every(gap => gap >= 2), JSON.stringify(spaced));
    await t.shot("set-video-watch-03-history");
    await page.click(CHIP(s2));
    await t.settle();
    check("…a tap on it plays the video; History stays",
        eq(await played(), [K(s1), K(s2)]) && page.url().endsWith(historyHash) && !(await page.$("#edit-session-back-btn")), JSON.stringify(await played()));
    await page.click(CHIP(s3));
    await page.waitForSelector("#edit-session-back-btn");
    check("…a tap on a set without one opens the session, as before", eq(await played(), [K(s1), K(s2)]));

    // --- Delete set from the summary (sets 1 and 2 filmed, 3 not) ---
    const serverSets = async id => (await t.api("GET", `/sessions/${id}/sets`)).map(x => x.id);
    const benchCount = () => page.$eval(".summary-exercise-card .summary-exercise-count", e => e.textContent);
    await openSummary();
    await t.waitFor(sel => !!document.querySelector(sel), ROW(s1) + ".has-video");
    await menu(s1);
    await choose("Delete set");
    let msg = await t.confirmText();
    check("Delete set asks, naming the set and its video", msg === `Delete set 1 of ${bench.name} and its video?`, msg);
    await t.shot("set-video-watch-04-delete-set");
    await page.click(".modal-cancel");
    await t.settle();
    check("…Cancel keeps both", (await serverSets(s.id)).includes(s1) && K(s1) in (await videos()));
    await menu(s1);
    await choose("Delete set");
    await t.confirmText();
    await page.click(".modal-confirm");
    await page.waitForFunction(id => !document.querySelector(`.summary-set-num[data-set-id="${id}"]`), {}, s1);
    await t.settle();
    const nums = await page.$$eval(".summary-exercise-card:first-child .summary-set-num span", ns => ns.map(n => n.textContent));
    check("…Delete set: the set and its video go; the summary drawn again (2 sets, numbered 1, 2)",
        !(await serverSets(s.id)).includes(s1) && !(K(s1) in (await videos())) && (await benchCount()) === "2 sets" && eq(nums, ["1", "2"])
            && page.url().endsWith(summaryHash),
        JSON.stringify({ nums, count: await benchCount(), videos: await videos() }));
    await menu(s3);
    await choose("Delete set");
    msg = await t.confirmText();
    check("a set with no video: asked too, without the video", msg === `Delete set 2 of ${bench.name}?`, msg);
    await page.click(".modal-confirm");
    await page.waitForFunction(id => !document.querySelector(`.summary-set-num[data-set-id="${id}"]`), {}, s3);
    check("…gone; the filmed one left keeps its video", !(await serverSets(s.id)).includes(s3) && K(s2) in (await videos()));

    // A workout with one set: deleting it deletes the workout.
    const one = await t.finishedSession(workout.id, [[bench, { weight: 50, reps: 5 }]]);
    const [only] = await serverSets(one.id);
    await t.reloadAt(`#/workouts/${workout.id}/sessions/${one.id}?date=${one.date}`);
    await page.waitForSelector(ROW(only));
    await t.settle();
    await menu(only);
    await choose("Delete set");
    msg = await t.confirmText();
    check("the workout's only set: the question says the workout goes too",
        msg === `Delete set 1 of ${bench.name}? It's this workout's only set, so the workout is deleted too.`, msg);
    await page.click(".modal-confirm");
    await page.waitForFunction(h => !location.hash.startsWith(h), { timeout: 10000 }, `#/workouts/${workout.id}/sessions/${one.id}`);
    check("…the workout is gone, the page left as Back would", await t.sessionGone(workout.id, one.id), page.url());
});
