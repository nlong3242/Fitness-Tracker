/* The app's number boxes stop at what the server takes (config.js):
   - a set's weight stops at 2000 kg the way seconds stop at 59 (the extra
     digit isn't kept), with a note on the row's error line
     (components/setInputRow.js); 2000 itself saves
   - a weigh-in is 20 to 500 kg once rounded to one decimal, like the
     server: on Home's tile (views/home.js) a weight out of range isn't
     sent and the tile says why; in the Add Weigh-in form
     (components/modals.js) Save says why and stays open. 19.96 is 20.0
     and saves; 19.94 doesn't. */
const { run } = require("./harness.cjs");

run({ prefix: "limits", workoutName: "Limits Day", exercises: 1 }, "#/workouts", async t => {
    const { page, check } = t;
    const today = new Date().toLocaleDateString("en-CA");

    // Every weigh-in the page sends.
    const weighIns = [];
    t.setOnRequest(function(req, url) {
        if (req.method() === "PUT" && /\/bodyweight\/\d{4}-\d{2}-\d{2}$/.test(url)) weighIns.push(req.postData());
        return false;
    });

    // --- A set's weight ---
    await t.startWorkout();
    await page.click(".exercise-card.active .add-set-btn");
    const row = await page.waitForSelector(".exercise-card.active .set-input-row");
    const weight = await row.$(".weight-input");
    const rowState = () => row.evaluate(r => ({
        w: r.querySelector(".weight-input").value,
        note: r.classList.contains("limit-hit") ? r.querySelector(".set-input-error").textContent : null,
        shown: getComputedStyle(r.querySelector(".set-input-error")).display !== "none",
        saved: r.classList.contains("saved")
    }));

    await weight.type("2001");
    let s = await rowState();
    check("2001 kg: the last digit isn't kept", s.w === "200", JSON.stringify(s));
    check("…and the row says why", s.note === "Weight can be at most 2000 kg" && s.shown, JSON.stringify(s));
    await t.shot("fix-limits-01-set-weight");

    await weight.type("0");
    s = await rowState();
    check("2000 is allowed, and the note goes", s.w === "2000" && s.note === null && !s.shown, JSON.stringify(s));
    await weight.type(".5");
    s = await rowState();
    check("2000.5 stops at 2000.", s.w === "2000." && s.note !== null, JSON.stringify(s));
    // A pasted number over the limit is cut back to one that fits.
    await weight.evaluate(e => { e.value = "99999"; e.dispatchEvent(new Event("input", { bubbles: true })); });
    s = await rowState();
    check("a pasted 99999 becomes 999", s.w === "999" && s.note !== null, JSON.stringify(s));

    await weight.evaluate(e => { e.value = ""; e.dispatchEvent(new Event("input", { bubbles: true })); });
    await weight.type("2000");
    const posted = t.response("POST", /\/sets\?exerciseId=/);
    await (await row.$(".reps-input")).type("5");
    await page.evaluate(() => document.activeElement.blur());
    const set = await (await posted).json();
    check("2000 × 5 saves", set.weight === 2000 && set.reps === 5, JSON.stringify(set));
    check("…as a logged row", await t.waitFor(() =>
        document.querySelector(".exercise-card.active .set-input-row").classList.contains("saved")));

    // --- Home's Bodyweight tile ---
    await t.openHome();
    await t.clock.install();   // Home ignores a tap within 400 ms of editing ending
    const tile = () => page.evaluate(() => {
        const range = document.getElementById("home-weight-range");
        return {
            value: document.getElementById("home-weight-value").textContent,
            note: range.hidden ? null : range.textContent,
            height: Math.round(document.getElementById("home-weight-tile").getBoundingClientRect().height)
        };
    });
    async function logOnTile(text) {
        await t.clock.tick(500);
        await t.tap("#home-log-weight-btn");
        await t.waitFor(() => document.activeElement === document.getElementById("home-weight-input"));
        await page.keyboard.type(text);
        await page.keyboard.press("Enter");
        await t.settle();
    }

    await logOnTile("600");
    let h = await tile();
    check("600 kg on Home isn't sent", weighIns.length === 0, weighIns.join(" "));
    check("…the tile says why and keeps its weight", h.note === "Must be 20–500 kg" && h.value === "–", JSON.stringify(h));
    check("…and stays 168px tall", h.height === 168, h.height);
    await t.shot("fix-limits-02-home-tile");

    await logOnTile("19.94");
    h = await tile();
    check("19.94 kg (19.9) isn't sent either", weighIns.length === 0 && h.note !== null, JSON.stringify(h));

    const put = t.response("PUT", new RegExp(`/bodyweight/${today}$`));
    await logOnTile("19.96");
    const saved = await (await put).json();
    h = await tile();
    check("19.96 kg is sent and kept as 20.0", saved.weightKg === 20 && weighIns.length === 1, JSON.stringify(saved));
    check("…the note is gone", h.note === null, JSON.stringify(h));

    // --- The Add Weigh-in form (Bodyweight page) ---
    await t.clock.tick(500);
    await t.tap("#home-weight-tile .home-tile-title");
    await page.waitForSelector("#bw-add-btn");
    await t.settle();
    await t.tap("#bw-add-btn");
    const kg = await page.waitForSelector("#weighin-kg");
    const form = () => page.evaluate(() => {
        const error = document.getElementById("weighin-error");
        return { open: !!document.getElementById("weighin-kg"), error: error && !error.hidden ? error.textContent : null };
    });

    await kg.type("500.05");
    await page.click("#weighin-save");
    let f = await form();
    check("500.05 kg (500.1): Save says why", f.open && f.error === "Weight must be between 20 and 500 kg.", JSON.stringify(f));
    check("…and sends nothing", weighIns.length === 1, weighIns.join(" "));
    await t.shot("fix-limits-03-weighin-form");

    await kg.evaluate(e => { e.value = ""; });
    await kg.type("15");
    await page.click("#weighin-save");
    f = await form();
    check("15 kg: the same", f.open && f.error !== null && weighIns.length === 1, JSON.stringify(f));

    await kg.evaluate(e => { e.value = ""; });
    await kg.type("500.04");
    const added = t.response("PUT", /\/bodyweight\/\d{4}-\d{2}-\d{2}$/);
    await page.click("#weighin-save");
    const entry = await (await added).json();
    check("500.04 kg saves as 500.0", entry.weightKg === 500, JSON.stringify(entry));
    check("…and the form closes", await t.waitFor(() => !document.getElementById("weighin-kg")));
});
