/* An exercise's primary and secondary muscle groups (V25) on the form
   (views/exerciseEdit.js): two rows, each a box opening one page with
   every muscle (config.js MUSCLES): primary ones deep pink, secondary ones
   green. A tap adds or takes off a muscle of that page's group; the
   other group's are locked, both ways. Saved as lists ("Chest, Triceps"), in the list's order. A value
   typed in before the list is read into it ("tris" → Triceps, "lower
   back" → Erectors); a word not on it shows after the list until taken
   off. The library's Muscle filter finds either group; the Overview shows
   them on two lines. */
const { run } = require("./harness.cjs");

run({ prefix: "exmuscle", workoutName: "Muscle Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;

    // A box low on the form can sit under the fixed Create bar: bring it to the middle first, as a thumb would.
    const tapClear = async sel => {
        await page.evaluate(s => document.querySelector(s).scrollIntoView({ block: "center" }), sel);
        await t.settle();
        await page.click(sel);
    };

    const old = await t.api("POST", "/exercises", { name: "Aaa Old Typed", category: "CHEST", primaryMuscleGroups: "tris, chest, lower back" });
    const odd = await t.api("POST", "/exercises", { name: "Aac Odd Typed", category: "CHEST", primaryMuscleGroups: "Serratus" });

    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector(".library-row");
    await t.settle();

    const rows = () => page.evaluate(() => {
        const card = id => document.getElementById(id);
        const value = id => card(id).classList.contains("unset") ? "None" : card(id).querySelector(".exe-pick-card-value").textContent;
        return {
            primary: value("exe-primary-btn"), primaryUnset: card("exe-primary-btn").classList.contains("unset"),
            secondary: value("exe-secondary-btn"), secondaryUnset: card("exe-secondary-btn").classList.contains("unset"),
            cards: [...document.querySelectorAll("#exe-primary-btn, #exe-secondary-btn")].map(c => c.textContent.replace(/\s+/g, " ").trim()),
            labels: [...document.querySelectorAll(".exe-row-label")].map(l => l.textContent),
            saveOff: document.getElementById("exe-save-btn").disabled
        };
    });
    const musclePage = () => page.evaluate(() => ({
        title: document.querySelector(".exh-page-title").textContent,
        all: [...document.querySelectorAll(".pick-btn")].map(b => b.dataset.choice),
        primary: [...document.querySelectorAll(".pick-btn.primary")].map(b => b.dataset.choice),
        secondary: [...document.querySelectorAll(".pick-btn.secondary")].map(b => b.dataset.choice),
        locked: [...document.querySelectorAll(".pick-btn:disabled")].map(b => b.dataset.choice),
        pressed: [...document.querySelectorAll('.pick-btn[aria-pressed="true"]')].map(b => b.dataset.choice),
        colours: (() => {
            const c = sel => { const b = document.querySelector(sel); return b ? getComputedStyle(b).backgroundColor : null; };
            return { p: c(".pick-btn.primary"), s: c(".pick-btn.secondary"), n: c(".pick-btn:not(.primary):not(.secondary)") };
        })()
    }));
    const open = async which => {
        await tapClear(`#exe-${which}-btn`);
        await page.waitForSelector(".pick-grid .pick-btn");
        await t.settle();
    };
    const tap = m => page.evaluate(x => document.querySelector(`.pick-btn[data-choice="${x}"]`).click(), m);
    const back = async () => {
        await page.click("#pick-back-btn");
        await page.waitForSelector("#exe-primary-btn");
        await t.settle();
    };
    const openEdit = async id => {
        // The exercise page has no tab bar: Back first.
        if (await page.$("#exp-back-btn")) { await page.click("#exp-back-btn"); await t.settle(); }
        await page.click('#bottom-nav [data-tab="exercises"]');
        await page.waitForSelector(`.library-row[data-id="${id}"]`);
        await t.settle();
        await page.evaluate(i => document.querySelector(`.library-row[data-id="${i}"]`).click(), id);
        await page.waitForSelector(".page-top .more-btn");
        await t.settle();
        await page.click(".page-top .more-btn");
        await page.waitForSelector(".action-menu-item");
        await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent === "Edit exercise").click());
        await page.waitForSelector("#exe-primary-btn");
        await t.settle();
    };

    // Create: both groups None to start.
    await page.click("#library-create-btn");
    await page.waitForSelector("#exe-primary-btn");
    let r = await rows();
    check("two boxes, Primary and Secondary muscle groups; no drop-down",
        r.cards.length === 2 && !(await page.$("#exe-muscle")), JSON.stringify(r.cards));
    check("each a small label over Select …, greyed",
        r.cards.join("|") === "Primary muscle groups Select primary muscle groups|Secondary muscle groups Select secondary muscle groups"
        && r.primaryUnset && r.secondaryUnset, JSON.stringify(r));
    await page.type("#exe-name", "Aab New Press");
    await page.click('#exe-categories [data-category="CHEST"]');

    // Primary: more than one.
    await open("primary");
    let m = await musclePage();
    check("the Primary page lists all 16 muscles, none picked",
        m.title === "Primary muscle groups" && m.all.length === 16 && m.all[0] === "Chest" && m.all.includes("Erectors") && m.primary.length === 0, JSON.stringify(m));
    await tap("Shoulders");
    await tap("Chest");
    m = await musclePage();
    check("two primary ones picked, deep pink", m.primary.join() === "Chest,Shoulders" && m.pressed.join() === "Chest,Shoulders"
        && m.colours.p !== m.colours.n, JSON.stringify(m));
    await back();
    r = await rows();
    check("‹ Back: the box shows them, in the list's order",
        r.primary === "Chest, Shoulders" && !r.primaryUnset && r.secondaryUnset, JSON.stringify(r));

    // Secondary: primary ones locked.
    await open("secondary");
    m = await musclePage();
    check("the Secondary page shows the primary ones, locked", m.title === "Secondary muscle groups"
        && m.locked.join() === "Chest,Shoulders" && m.primary.join() === "Chest,Shoulders", JSON.stringify(m));
    await tap("Chest");
    await tap("Triceps");
    await tap("Biceps");
    m = await musclePage();
    check("a tap on a locked one does nothing; others turn green", m.primary.join() === "Chest,Shoulders"
        && m.secondary.join() === "Triceps,Biceps" && m.pressed.join() === "Triceps,Biceps" && m.colours.s !== m.colours.p && m.colours.s !== m.colours.n,
        JSON.stringify(m));
    await t.shot("exercise-muscles-secondary-page");
    await back();
    r = await rows();
    check("the Secondary row lists them", r.secondary === "Triceps, Biceps", r.secondary);

    // Primary again: the secondary ones are locked; taking one off on its
    // own page frees it.
    await open("primary");
    m = await musclePage();
    const tags = await page.evaluate(() => [...document.querySelectorAll(".pick-btn:disabled .pick-btn-tag")].map(x => x.textContent));
    check("on the Primary page the secondary ones are locked", m.locked.join() === "Triceps,Biceps" && tags.join() === "Secondary,Secondary", JSON.stringify(m));
    await tap("Triceps");
    m = await musclePage();
    check("a tap on a locked secondary one does nothing", m.primary.join() === "Chest,Shoulders" && m.secondary.join() === "Triceps,Biceps", JSON.stringify(m));
    await t.shot("exercise-muscles-primary-page");
    await back();
    await open("secondary");
    await tap("Triceps");
    await back();
    await open("primary");
    await tap("Triceps");
    await back();
    r = await rows();
    check("taken off Secondary, it can be made primary", r.primary === "Chest, Shoulders, Triceps" && r.secondary === "Biceps", JSON.stringify(r));
    await t.shot("exercise-muscles-form");

    await page.click("#exe-save-btn");
    await page.waitForFunction(() => !document.getElementById("exe-save-btn"));
    await t.settle();
    const made = (await t.api("GET", "/exercises")).find(e => e.name === "Aab New Press");
    check("saved as two lists", made && made.muscles === "Chest, Shoulders, Triceps" && made.secondaryMuscles === "Biceps",
        made && JSON.stringify([made.muscles, made.secondaryMuscles]));

    // The Overview: two lines.
    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector(`.library-row[data-id="${made.id}"]`);
    await t.settle();
    await page.evaluate(i => document.querySelector(`.library-row[data-id="${i}"]`).click(), made.id);
    await page.waitForSelector(".exo-box");
    const facts = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll(".exo-box")].map(f => [f.querySelector(".exo-box-label").textContent, f.querySelector(".exo-box-value").textContent.trim()])));
    check("the Overview: Primary and Secondary muscle groups in boxes of their own",
        facts["Primary muscle groups"] === "Chest, Shoulders, Triceps" && facts["Secondary muscle groups"] === "Biceps", JSON.stringify(facts));
    await page.click(".page-top .back-link");
    await page.waitForSelector("#library-filter-btn");
    await t.settle();

    // The library's Muscle filter: either group, and old typed-in words.
    await page.click("#library-filter-btn");
    await page.waitForSelector(".sheet-backdrop.open #library-muscle-row .filter-pill");
    const pickMuscle = x => page.evaluate(y => [...document.querySelectorAll("#library-muscle-row .filter-pill")].find(p => p.textContent === y).click(), x);
    const names = () => page.$$eval(".library-name", ns => ns.map(n => n.textContent));
    await pickMuscle("Biceps");
    await t.settle();
    check("the Biceps filter finds it by its secondary muscle", (await names()).includes("Aab New Press"));
    await pickMuscle("Triceps");
    await t.settle();
    let n = await names();
    check("the Triceps filter: it, and the old typed-in one (tris)", n.includes("Aab New Press") && n.includes("Aaa Old Typed"));
    await pickMuscle("Erectors");
    await t.settle();
    check("lower back is found as Erectors", (await names()).includes("Aaa Old Typed"));
    await page.click("#library-filter-clear");
    await page.click("#library-filter-show");
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));

    // The old one: read in, not a change.
    await openEdit(old.id);
    r = await rows();
    check("old text read in as primary muscles; Save stays off", r.primary === "Triceps, Chest, Erectors" && r.secondary === "None" && r.saveOff, JSON.stringify(r));

    // A word not on the list shows after it, picked, until taken off.
    await page.click("#exe-cancel-btn");
    await page.waitForSelector(".page-top .more-btn");
    await openEdit(odd.id);
    r = await rows();
    check("Serratus kept", r.primary === "Serratus" && r.saveOff, JSON.stringify(r));
    await open("primary");
    m = await musclePage();
    check("Serratus shows after the list, picked", m.all.length === 17 && m.all[16] === "Serratus" && m.primary.join() === "Serratus", JSON.stringify(m.all));
    await tap("Serratus");
    await back();
    r = await rows();
    check("taken off: None, and a change", r.primary === "None" && !r.saveOff, JSON.stringify(r));
    await page.click("#exe-save-btn");
    await page.waitForFunction(() => !document.getElementById("exe-save-btn"));
    await t.settle();
    const after = (await t.api("GET", "/exercises")).find(e => e.id === odd.id);
    check("None saves no muscle", after.muscles === null && after.secondaryMuscles === null, JSON.stringify([after.muscles, after.secondaryMuscles]));
});
