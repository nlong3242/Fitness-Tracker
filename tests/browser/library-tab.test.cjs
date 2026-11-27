/* The Exercises tab (views/library.js, components/libraryList.js): no
   Back; a search box with a magnifier and the count; categories on one
   line that scrolls sideways; rows straight on the page (no box each)
   with the equipment and a Custom tag on a grey line; Create Exercise
   floating above the tab bar, never covering the last row. */
const { run } = require("./harness.cjs");

run({ prefix: "libtab", workoutName: "Lib Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;

    await t.api("POST", "/exercises", { name: "Aaa Custom Press", category: "CHEST", equipment: "Barbell" });
    await t.api("POST", "/exercises", { name: "Aab Bare Move", category: "CHEST" });
    const all = await t.api("GET", "/exercises");

    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector(".library-row");
    await t.settle();

    check("no Back on the tab", !(await page.$("#library-back-btn")) && !(await page.$(".back-link")));
    const title = await page.$eval(".tab-title", e => e.textContent);
    check("titled Exercises", title === "Exercises", title);
    const placeholder = await page.$eval("#library-search", e => e.placeholder);
    check("the search says how many", placeholder === `Search ${all.length} exercises`, placeholder);
    check("a magnifier in the search box", !!(await page.$(".search-box svg")));

    // Categories live in the Filters sheet, not on the page.
    check("no pills on the page", !(await page.$("#app-content .filter-pill")));
    check("no category picked: no chip, no dot",
        !(await page.$("#library-active-filters .filter-chip")) && await page.$eval(".filter-btn-dot", d => d.hidden));
    await page.click("#library-filter-btn");
    await page.waitForSelector(".sheet-backdrop.open #library-pill-row .filter-pill");
    await t.settle();
    const sheet = await page.evaluate(() => ({
        title: document.querySelector(".sheet-title").textContent,
        label: document.querySelector(".sheet .section-label").textContent,
        pills: [...document.querySelectorAll("#library-pill-row .filter-pill")].map(p => p.textContent),
        clearOff: document.getElementById("library-filter-clear").disabled,
        bottom: Math.round(document.querySelector(".sheet").getBoundingClientRect().bottom)
    }));
    check("the sheet: Filters, Category, every category",
        sheet.title === "Filters" && sheet.label === "Category" && sheet.pills.join(",") === "Chest,Arms,Back,Legs,Shoulders,Core,Cardio,Other",
        JSON.stringify(sheet));
    check("up from the bottom", sheet.bottom === 844, String(sheet.bottom));
    check("Clear is off with nothing picked", sheet.clearOff);
    await t.shot("library-filters");
    // A tap outside closes it as it was.
    await page.mouse.click(195, 60);
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    check("a tap outside closes it, nothing picked", !(await page.$("#library-active-filters .filter-chip")));

    // Dragged down: follows, springs back from a short drag, closes from a long one.
    const openSheet = async () => {
        await page.click("#library-filter-btn");
        await page.waitForSelector(".sheet-backdrop.open #library-pill-row .filter-pill");
        await t.settle();
    };
    const sheetTop = () => page.$eval(".sheet", s => Math.round(s.getBoundingClientRect().top));
    const dragFrom = async (x, y, dy, opts = {}) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + dy, { steps: 12 });
        if (opts.during) await opts.during();
        if (opts.pause) await new Promise(r => setTimeout(r, 150)); // let go slowly: no flick
        await page.mouse.up();
    };
    await openSheet();
    const restTop = await sheetTop();
    const handle = await (await page.$(".sheet-handle")).boundingBox();
    let midTop = null;
    await dragFrom(handle.x + handle.width / 2, handle.y + 8, 30, { pause: true, during: async () => { midTop = await sheetTop(); } });
    check("follows the finger", midTop === restTop + 30, `${midTop} vs ${restTop}`);
    await t.settle();
    check("a short drag: springs back", !!(await page.$(".sheet-backdrop.open")) && await sheetTop() === restTop, String(await sheetTop()));
    await dragFrom(handle.x + handle.width / 2, handle.y + 8, 160, { pause: true });
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    check("a long drag: closes, nothing picked", !(await page.$("#library-active-filters .filter-chip")));
    // A drag that starts on a pill moves the sheet; it doesn't pick the pill.
    await openSheet();
    const chestPill = await (await page.$("#library-pill-row .filter-pill")).boundingBox();
    await dragFrom(chestPill.x + 10, chestPill.y + 10, 160, { pause: true });
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    check("dragged from a pill: closes without picking it", !(await page.$("#library-active-filters .filter-chip")));
    // A quick flick down closes it from a short way.
    await openSheet();
    await dragFrom(handle.x + handle.width / 2, handle.y + 8, 60);
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"), { timeout: 3000 }).catch(() => {});
    check("a flick down closes it", !(await page.$(".sheet-backdrop")));
    // A plain tap on a pill after all that still picks it (no tap left swallowed).
    await openSheet();
    await page.click("#library-pill-row .filter-pill");
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    check("a tap still picks", ((await page.$eval("#library-active-filters .filter-chip", c => c.textContent)) || "").startsWith("Chest"));
    await page.click("#library-active-filters .filter-chip");
    await page.waitForFunction(() => !document.querySelector("#library-active-filters .filter-chip"));

    // Pick Legs: applies, closes, a chip and a dot show it.
    await page.click("#library-filter-btn");
    await page.waitForSelector(".sheet-backdrop.open #library-pill-row .filter-pill");
    await page.evaluate(() => [...document.querySelectorAll("#library-pill-row .filter-pill")].find(p => p.textContent === "Legs").click());
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    const legs = await page.evaluate(() => ({
        chip: (document.querySelector("#library-active-filters .filter-chip") || {}).textContent,
        dot: !document.querySelector(".filter-btn-dot").hidden,
        label: document.querySelector(".library-group-heading").textContent.replace(/\s+/g, " ").trim(),
        groups: document.querySelectorAll(".library-group-heading").length
    }));
    const legCount = all.filter(e => e.category === "LEGS").length;
    check("Legs picked: a chip and a dot", legs.chip === "Legs✕" && legs.dot, JSON.stringify(legs));
    check("only Legs, labelled with its count", legs.groups === 1 && legs.label === `Legs ${legCount}`, JSON.stringify(legs));
    await t.shot("library-legs");
    // The chip clears it.
    await page.click("#library-active-filters .filter-chip");
    await page.waitForFunction(() => document.querySelectorAll(".library-group-heading").length > 1);
    check("the chip clears it", !(await page.$("#library-active-filters .filter-chip")) && await page.$eval(".filter-btn-dot", d => d.hidden));
    // Clear in the sheet does too.
    await page.click("#library-filter-btn");
    await page.waitForSelector(".sheet-backdrop.open #library-pill-row .filter-pill");
    await page.evaluate(() => [...document.querySelectorAll("#library-pill-row .filter-pill")].find(p => p.textContent === "Core").click());
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    await page.click("#library-filter-btn");
    await page.waitForSelector(".sheet-backdrop.open #library-filter-clear:not(:disabled)");
    await page.click("#library-filter-clear");
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop") && document.querySelectorAll(".library-group-heading").length > 1);
    check("Clear shows them all again", true);
    check("the page doesn't scroll sideways", await page.evaluate(() => document.documentElement.scrollWidth) <= 390);

    // Rows: no box each; the grey line.
    const row = name => page.$$eval(".library-row", (rows, n) => {
        const r = rows.find(x => x.querySelector(".library-name").textContent === n);
        if (!r) return null;
        const sub = r.querySelector(".library-sub");
        const st = getComputedStyle(r);
        return {
            sub: sub ? sub.textContent : null,
            tag: !!r.querySelector(".library-tag"),
            chevron: !!r.querySelector(".library-chevron"),
            boxed: st.borderTopStyle !== "none" || st.boxShadow !== "none"
        };
    }, name);
    const custom = await row("Aaa Custom Press");
    check("Custom with equipment: both on the grey line", custom && custom.sub === "BarbellCustom" && custom.tag, JSON.stringify(custom));
    check("no box around a row", custom && !custom.boxed, JSON.stringify(custom));
    check("a › on the row", custom && custom.chevron);
    const bare = await row("Aab Bare Move");
    check("no equipment: just the tag", bare && bare.sub === "Custom", JSON.stringify(bare));
    const builtIn = all.find(e => e.builtIn && e.equipment);
    const builtInRow = await row(builtIn.name);
    check("built-in: equipment, no tag", builtInRow && builtInRow.sub === builtIn.equipment && !builtInRow.tag, JSON.stringify(builtInRow));

    const heading = await page.$eval(".library-group-heading", h => h.textContent.replace(/\s+/g, " ").trim());
    const chest = all.filter(e => e.category === "CHEST").length;
    check("group label with its count", heading === `Chest ${chest}`, heading);
    await t.shot("library-tab");

    // Create floats above the tab bar.
    const fab = await page.$eval("#library-create-btn", b => {
        const r = b.getBoundingClientRect();
        const nav = document.getElementById("bottom-nav").getBoundingClientRect();
        return { fixed: getComputedStyle(b).position === "fixed", gap: Math.round(nav.top - r.bottom), w: Math.round(r.width) };
    });
    check("Create Exercise floats just above the tab bar", fab.fixed && fab.gap >= 0 && fab.gap < 24, JSON.stringify(fab));

    // The last row can scroll clear of it.
    await page.evaluate(() => { const s = document.getElementById("app-scroll"); s.scrollTop = s.scrollHeight; });
    await t.settle();
    const clear = await page.evaluate(() => {
        const rows = document.querySelectorAll(".library-row");
        const last = rows[rows.length - 1].getBoundingClientRect();
        return Math.round(document.getElementById("library-create-btn").getBoundingClientRect().top - last.bottom);
    });
    check("the last row clears it", clear >= 0, String(clear));
    await page.evaluate(() => { document.getElementById("app-scroll").scrollTop = 0; });

    // Search still works; opening a row still works.
    await page.type("#library-search", "aaa custom");
    await page.waitForFunction(() => document.querySelectorAll(".library-row").length === 1);
    check("search narrows the list", true);
    await t.tap(".library-row");
    await page.waitForSelector(".page-top .back-link");
    const name = await page.$eval(".exh-page-title", e => e.textContent);
    check("a row opens its exercise", name === "Aaa Custom Press", name);

    // Create Exercise opens the form.
    await page.click(".page-top .back-link");
    await page.waitForSelector("#library-create-btn");
    await t.settle();
    await page.click("#library-create-btn");
    await page.waitForSelector("#exe-cancel-btn");
    check("Create Exercise opens the form", true);
});
