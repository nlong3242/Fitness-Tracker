/* An exercise's main muscle on the form (views/exerciseEdit.js) is picked
   from a drop-down (config.js MUSCLES, Uncategorised first), so the
   library's Muscle filter works for Custom exercises too. Others it
   already has stay after it ("Also works"). Saved as "Chest, Triceps",
   the built-ins' spelling. A value typed in before the list is read into
   it ("tris" → Triceps, "lower back" → Erectors); a word not on it stays
   a choice, picked, until another is. */
const { run } = require("./harness.cjs");

run({ prefix: "exmuscle", workoutName: "Muscle Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;

    const old = await t.api("POST", "/exercises", { name: "Aaa Old Typed", category: "CHEST", primaryMuscleGroups: "tris, chest, lower back" });
    const odd = await t.api("POST", "/exercises", { name: "Aac Odd Typed", category: "CHEST", primaryMuscleGroups: "Serratus" });

    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector(".library-row");
    await t.settle();

    const form = () => page.evaluate(() => ({
        value: document.getElementById("exe-muscle").value,
        unset: document.getElementById("exe-muscle").classList.contains("unset"),
        note: document.getElementById("exe-muscle-others").hidden ? null : document.getElementById("exe-muscle-others").textContent,
        options: [...document.querySelectorAll("#exe-muscle option")].map(o => o.textContent),
        saveOff: document.getElementById("exe-save-btn").disabled
    }));
    const openEdit = async id => {
        await page.click('#bottom-nav [data-tab="exercises"]');
        await page.waitForSelector(`.library-row[data-id="${id}"]`);
        await t.settle();
        await page.evaluate(i => document.querySelector(`.library-row[data-id="${i}"]`).click(), id);
        await page.waitForSelector(".page-top .more-btn");
        await t.settle();
        await page.click(".page-top .more-btn");
        await page.waitForSelector(".action-menu-item");
        await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent === "Edit exercise").click());
        await page.waitForSelector("#exe-muscle");
    };

    // Create: Uncategorised to start, then pick one.
    await page.click("#library-create-btn");
    await page.waitForSelector("#exe-muscle");
    let f = await form();
    check("a drop-down, not pills or a text box", !(await page.$("#exe-muscles")) && !(await page.$("input#exe-muscle")));
    check("Uncategorised first, then 16 muscles by area",
        f.options.length === 17 && f.options[0] === "Uncategorised" && f.options[1] === "Chest" && f.options.includes("Erectors")
        && !f.options.includes("Middle back") && !f.options.includes("Lower back"), f.options.join(","));
    check("starts Uncategorised, greyed", f.value === "" && f.unset && f.note === null, JSON.stringify(f));
    await page.type("#exe-name", "Aab New Press");
    await page.click('#exe-categories [data-category="CHEST"]');
    await page.select("#exe-muscle", "Triceps");
    f = await form();
    check("picked: not greyed", f.value === "Triceps" && !f.unset);
    await t.shot("exercise-muscles-form");
    const created = page.waitForResponse(r => r.request().method() === "POST" && /\/exercises$/.test(r.url()));
    await page.click("#exe-save-btn");
    await created;
    await page.waitForSelector(".library-row");
    let made = (await t.api("GET", "/exercises")).find(e => e.name === "Aab New Press");
    check("saved", made && made.muscles === "Triceps", made && made.muscles);

    // The library's Muscle filter finds it, and the old typed-in "tris".
    await page.click("#library-filter-btn");
    await page.waitForSelector(".sheet-backdrop.open #library-muscle-row .filter-pill");
    const pickMuscle = m => page.evaluate(x => [...document.querySelectorAll("#library-muscle-row .filter-pill")].find(p => p.textContent === x).click(), m);
    await pickMuscle("Triceps");
    await t.settle();
    const names = await page.$$eval(".library-name", ns => ns.map(n => n.textContent));
    check("the Triceps filter shows it", names.includes("Aab New Press"), names.slice(0, 5).join(","));
    check("and the old typed-in one (tris)", names.includes("Aaa Old Typed"));
    await pickMuscle("Erectors");
    await t.settle();
    check("lower back is found as Erectors", (await page.$$eval(".library-name", ns => ns.map(n => n.textContent))).includes("Aaa Old Typed"));
    await page.click("#library-filter-clear");
    check("Clear: no muscle picked", !(await page.$("#library-muscle-row .filter-pill.selected")));
    await page.click("#library-filter-show");
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));

    // Edit the old one: its first is the main one, the rest "Also works".
    await openEdit(old.id);
    f = await form();
    check("old text read in: Triceps the main one", f.value === "Triceps", JSON.stringify(f));
    check("the others under it", f.note === "Also works: Chest, Erectors", f.note);
    check("reading it in isn't a change: Save stays off", f.saveOff);
    await page.select("#exe-muscle", "Chest");
    f = await form();
    // The old main one is replaced, not moved; the one picked isn't listed twice.
    check("a main one from the others: replaces the old, not listed twice", f.note === "Also works: Erectors", f.note);
    check("a change", !f.saveOff);
    const saved = page.waitForResponse(r => r.request().method() === "PUT" && /\/exercises\/\d+$/.test(r.url()));
    await page.click("#exe-save-btn");
    await saved;
    let after = (await t.api("GET", "/exercises")).find(e => e.id === old.id);
    check("saved main first, the others after", after.muscles === "Chest, Erectors", after.muscles);

    // A word not on the list stays a choice until another is picked.
    await openEdit(odd.id);
    f = await form();
    check("Serratus kept as the main one", f.value === "Serratus" && f.options[f.options.length - 1] === "Serratus" && f.saveOff,
        JSON.stringify(f));
    await page.select("#exe-muscle", "");
    const cleared = page.waitForResponse(r => r.request().method() === "PUT" && /\/exercises\/\d+$/.test(r.url()));
    await page.click("#exe-save-btn");
    await cleared;
    after = (await t.api("GET", "/exercises")).find(e => e.id === odd.id);
    check("Uncategorised saves no muscle", after.muscles === null, String(after.muscles));
});
