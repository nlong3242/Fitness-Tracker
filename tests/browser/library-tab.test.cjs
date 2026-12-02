/* The Exercises tab (views/library.js, components/libraryList.js): no
   Back; a search box with a magnifier and the count; a Filters sheet
   (categories, muscles, equipment and logged as, several each; one type; one side); rows straight on the page (no
   box each) with the equipment and a Custom tag on a grey line; Create
   Exercise floating above the tab bar, never covering the last row. */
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

    // Filters live in a sheet, not on the page.
    check("no pills on the page", !(await page.$("#app-content .filter-pill")));
    check("nothing picked: no chip, no dot",
        !(await page.$("#library-active-filters .filter-chip")) && await page.$eval(".filter-btn-dot", d => d.hidden));
    const openSheet = async () => {
        await page.click("#library-filter-btn");
        await page.waitForSelector(".sheet-backdrop.open #library-pill-row .filter-pill");
        await t.settle();
    };
    const closeSheet = async () => {
        await page.click("#library-filter-show");
        await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    };
    const pickIn = (row, label) => page.evaluate((r, l) =>
        [...document.querySelectorAll(`#${r} .filter-pill`)].find(p => p.textContent === l).click(), row, label);
    const chips = () => page.$$eval("#library-active-filters .filter-chip", cs => cs.map(c => c.textContent.replace("✕", "")));
    const showLabel = () => page.$eval("#library-filter-show", b => b.textContent);
    const rowCount = () => page.$$eval(".library-row", rs => rs.length);

    await openSheet();
    const sheet = await page.evaluate(() => ({
        title: document.querySelector(".sheet-title").textContent,
        labels: [...document.querySelectorAll(".sheet .section-label")].map(l => l.textContent),
        cats: [...document.querySelectorAll("#library-pill-row .filter-pill")].map(p => p.textContent),
        muscles: [...document.querySelectorAll("#library-muscle-row .filter-pill")].map(p => p.textContent),
        types: [...document.querySelectorAll("#library-type-row .filter-pill")].map(p => p.textContent),
        logged: [...document.querySelectorAll("#library-log-row .filter-pill")].map(p => p.textContent),
        sides: [...document.querySelectorAll("#library-side-row .filter-pill")].map(p => p.textContent),
        equip: [...document.querySelectorAll("#library-equip-row .filter-pill")].map(p => p.textContent),
        clearOff: document.getElementById("library-filter-clear").disabled,
        bottom: Math.round(document.querySelector(".sheet").getBoundingClientRect().bottom),
        top: Math.round(document.querySelector(".sheet").getBoundingClientRect().top),
        scrolls: document.querySelector(".sheet").classList.contains("scrolls")
    }));
    check("the sheet: Category, Muscle, Type, Equipment, Logged as, Sides",
        sheet.title === "Filters" && sheet.labels.join(",") === "Category,Muscle,Type,Equipment,Logged as,Sides", JSON.stringify(sheet.labels));
    check("type: Compound, Isolation, Isometric", sheet.types.join(",") === "Compound,Isolation,Isometric", sheet.types.join(","));
    check("logged as: every way", sheet.logged.join(",") === "Weight & reps,Reps,Time,Distance & time,Weight & distance,Weight & time",
        sheet.logged.join(","));
    check("every category", sheet.cats.join(",") === "Chest,Arms,Back,Legs,Shoulders,Core,Cardio,Other", sheet.cats.join(","));
    check("muscles: 16 smaller pills by area; the sides; every equipment",
        sheet.muscles.length === 16 && sheet.muscles[0] === "Chest"
        && sheet.muscles.includes("Erectors") && !sheet.muscles.includes("Middle back") && !sheet.muscles.includes("Lower back") && sheet.sides.join(",") === "One side,Both sides"
        && sheet.equip.join(",") === "Barbell,Dumbbell,Cable,Pin-loaded machine,Plate-loaded machine,Smith machine,Cardio machine,Kettlebells,Body only,Bands,EZ Bar,Trap bar,Landmine,Plate,Medicine ball,Other",
        JSON.stringify(sheet));
    // Too many sections for one screen: it scrolls, its Show bar staying.
    check("up from the bottom, near full height, scrolling", sheet.bottom === 844 && sheet.top > 0 && sheet.top < 80 && sheet.scrolls,
        JSON.stringify(sheet));
    check("Clear is off with nothing picked", sheet.clearOff);
    check("Show says how many", await showLabel() === `Show ${all.length} exercises`, await showLabel());
    await t.shot("library-filters");
    // A tap outside closes it as it was.
    await page.mouse.click(195, 20);
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    check("a tap outside closes it, nothing picked", (await chips()).length === 0);

    // Dragged down: follows, springs back from a short drag, closes from a long one.
    const sheetTop = () => page.$eval(".sheet", s => Math.round(s.getBoundingClientRect().top));
    const dragFrom = async (x, y, dy, opts = {}) => {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x, y + dy, { steps: opts.steps || 12 });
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
    await dragFrom(handle.x + handle.width / 2, handle.y + 8, 200, { pause: true });
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    check("a long drag: closes, nothing picked", (await chips()).length === 0);
    // Too tall to fit, its body scrolls: a drag that starts on a pill
    // neither closes it nor picks the pill (only the top drags it).
    await openSheet();
    const chestPill = await (await page.$("#library-pill-row .filter-pill")).boundingBox();
    await dragFrom(chestPill.x + 10, chestPill.y + 10, 200, { pause: true });
    await t.settle();
    check("dragged from a pill: stays open, nothing picked", !!(await page.$(".sheet-backdrop.open"))
        && !(await page.$("#library-pill-row .filter-pill.active, #library-pill-row .filter-pill[aria-pressed=true]")));
    await page.mouse.click(195, 20);
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));
    check("…and closes from outside, nothing picked", (await chips()).length === 0);
    // A quick flick down closes it from a short way.
    await openSheet();
    /* Sent inside the page in one go, so it's quick on any machine: the
       sheet reads a flick from the moves in the last 80 ms, and with the
       full set running, each of Puppeteer's mouse steps (a round trip to
       the browser) can take longer than that, a stopped finger. */
    await page.evaluate((x, y) => {
        const sheet = document.querySelector(".sheet");
        const at = (type, dy) => sheet.dispatchEvent(new PointerEvent(type, {
            pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1,
            clientX: x, clientY: y + dy, bubbles: true, cancelable: true }));
        at("pointerdown", 0);
        at("pointermove", 30);
        at("pointermove", 60);
        at("pointerup", 60);
    }, handle.x + handle.width / 2, handle.y + 8);
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"), { timeout: 3000 }).catch(() => {});
    check("a flick down closes it", !(await page.$(".sheet-backdrop")));
    // The same 60 px let go after a pause isn't a flick: it springs back.
    await openSheet();
    await dragFrom(handle.x + handle.width / 2, handle.y + 8, 60, { pause: true });
    await t.settle();
    check("the same drag, let go slowly: stays open", !!(await page.$(".sheet-backdrop.open")) && await sheetTop() === restTop);
    await page.mouse.click(4, 4);
    await page.waitForFunction(() => !document.querySelector(".sheet-backdrop"));

    // A pick applies at once, behind the open sheet; the count follows.
    await openSheet();
    await page.click("#library-pill-row .filter-pill"); // Chest (a plain tap still picks)
    await t.settle();
    const chestCount = all.filter(e => e.category === "CHEST").length;
    check("a pick applies, the sheet stays open", !!(await page.$(".sheet-backdrop.open")) && (await chips()).join() === "Chest",
        (await chips()).join());
    check("the list behind follows", await rowCount() === chestCount, String(await rowCount()));
    check("Show counts what's left", await showLabel() === `Show ${chestCount} exercises`, await showLabel());
    // Categories take several: Chest and Legs both show, each its own group.
    await pickIn("library-pill-row", "Legs");
    await t.settle();
    const legsCount = all.filter(e => e.category === "LEGS").length;
    check("categories take several: Chest and Legs", (await chips()).join() === "Chest,Legs" && await rowCount() === chestCount + legsCount,
        `${(await chips()).join()} / ${await rowCount()} vs ${chestCount + legsCount}`);
    check("several are grouped", await page.$$eval(".library-group-heading", hs => hs.length) === 2);
    const pressed = await page.$$eval("#library-pill-row .filter-pill[aria-pressed=true]", ps => ps.map(p => p.textContent));
    check("each picked one shows as picked", pressed.length === 2, pressed.join());
    // Picking a picked one again unpicks only it.
    await pickIn("library-pill-row", "Chest");
    await t.settle();
    check("Chest again: unpicked, Legs stays", (await chips()).join() === "Legs", (await chips()).join());
    // Muscles take several too: working any of them.
    const works = (e, m) => `${e.muscles},${e.secondaryMuscles}`.includes(m);
    await pickIn("library-muscle-row", "Quadriceps");
    await pickIn("library-muscle-row", "Hamstrings");
    await t.settle();
    const quadOrHam = all.filter(e => e.category === "LEGS" && (works(e, "Quadriceps") || works(e, "Hamstrings"))).length;
    check("two muscles: either one", (await chips()).length === 3 && await rowCount() === quadOrHam, `${(await chips()).join()} / ${await rowCount()} vs ${quadOrHam}`);
    await pickIn("library-muscle-row", "Hamstrings");
    // Sections combine: Legs + Quadriceps + One side.
    await pickIn("library-side-row", "One side");
    await t.settle();
    const legsOneQuad = all.filter(e => e.category === "LEGS" && e.unilateral && works(e, "Quadriceps")).length;
    check("sections combine: chips for each", (await chips()).join() === "Legs,Quadriceps,One side", (await chips()).join());
    check("they combine", legsOneQuad > 0 && await rowCount() === legsOneQuad, `${await rowCount()} vs ${legsOneQuad}`);
    await t.shot("library-filters-picked");
    // Sides stay one pick: Both sides replaces One side.
    await pickIn("library-side-row", "Both sides");
    await t.settle();
    check("sides: one pick, Both replaced One", (await chips()).join() === "Legs,Quadriceps,Both sides", (await chips()).join());
    // Picking the picked one unpicks it.
    await pickIn("library-side-row", "Both sides");
    await t.settle();
    check("the picked one again unpicks it", (await chips()).join() === "Legs,Quadriceps", (await chips()).join());
    await closeSheet();
    const legs = await page.evaluate(() => ({
        dot: !document.querySelector(".filter-btn-dot").hidden,
        label: document.querySelector(".library-group-heading").textContent.replace(/\s+/g, " ").trim(),
        groups: document.querySelectorAll(".library-group-heading").length
    }));
    const legQuad = all.filter(e => e.category === "LEGS" && `${e.muscles},${e.secondaryMuscles}`.includes("Quadriceps")).length;
    check("closed: a chip each and a dot", legs.dot && (await chips()).join() === "Legs,Quadriceps", JSON.stringify(legs));
    check("one list, labelled with its count", legs.groups === 1 && legs.label === `Legs ${legQuad}`, JSON.stringify(legs));
    await t.shot("library-legs");
    // A chip unpicks just its own.
    await page.evaluate(() => [...document.querySelectorAll("#library-active-filters .filter-chip")].find(c => c.textContent.startsWith("Quadriceps")).click());
    await t.settle();
    check("a chip unpicks only its own", (await chips()).join() === "Legs", (await chips()).join());
    // Logged as takes several: Time or Weight & time, across every category.
    await openSheet();
    await pickIn("library-pill-row", "Legs");
    await pickIn("library-log-row", "Time");
    await pickIn("library-log-row", "Weight & time");
    await t.settle();
    const held = all.filter(e => e.logType === "TIME" || e.logType === "WEIGHT_TIME").length;
    check("logged as Time or Weight & time: chips for each", (await chips()).join() === "Time,Weight & time", (await chips()).join());
    check("logged as: either one", held > 0 && await rowCount() === held, `${await rowCount()} vs ${held}`);
    await t.shot("library-filters-logged");
    // Type: one pick; with Chest, the compound chest exercises.
    await page.click("#library-filter-clear");
    await pickIn("library-pill-row", "Chest");
    await pickIn("library-type-row", "Compound");
    await t.settle();
    const chestCompound = all.filter(e => e.category === "CHEST" && e.exerciseType === "Compound").length;
    check("Chest + Compound: chips for each", (await chips()).join() === "Chest,Compound", (await chips()).join());
    check("compound chest exercises", chestCompound > 0 && await rowCount() === chestCompound, `${await rowCount()} vs ${chestCompound}`);
    await pickIn("library-type-row", "Isolation");
    await t.settle();
    const chestIsolation = all.filter(e => e.category === "CHEST" && e.exerciseType === "Isolation").length;
    check("type: one pick, Isolation replaced Compound", (await chips()).join() === "Chest,Isolation"
        && await rowCount() === chestIsolation, `${(await chips()).join()} / ${await rowCount()} vs ${chestIsolation}`);
    // Isometric: the holds, across every category.
    await page.click("#library-filter-clear");
    await pickIn("library-type-row", "Isometric");
    await t.settle();
    const holds = all.filter(e => e.exerciseType === "Isometric").length;
    check("Isometric: the holds", holds > 0 && await rowCount() === holds, `${await rowCount()} vs ${holds}`);
    // Plate-loaded machines only, not the pinned ones.
    await page.click("#library-filter-clear");
    await pickIn("library-equip-row", "Plate-loaded machine");
    await t.settle();
    const plate = all.filter(e => e.equipment === "Plate-loaded machine").length;
    check("Plate-loaded machine: just those", plate > 0 && await rowCount() === plate, `${await rowCount()} vs ${plate}`);
    await page.click("#library-filter-clear");
    await pickIn("library-pill-row", "Legs");
    await closeSheet();
    // Equipment takes several: Body only or Bands, and Both sides.
    await openSheet();
    await pickIn("library-equip-row", "Body only");
    await pickIn("library-equip-row", "Bands");
    await pickIn("library-side-row", "Both sides");
    await t.settle();
    const bwBoth = all.filter(e => e.category === "LEGS" && !e.unilateral && ["Body only", "Bands"].includes(e.equipment)).length;
    check("equipment chips", (await chips()).join() === "Legs,Body only,Bands,Both sides", (await chips()).join());
    check("body only or bands, both sides", bwBoth > 0 && await rowCount() === bwBoth, `${await rowCount()} vs ${bwBoth}`);
    // Clear: everything, and Show counts them all.
    await page.click("#library-filter-clear");
    await t.settle();
    check("Clear unpicks everything", (await chips()).length === 0 && await showLabel() === `Show ${all.length} exercises`, await showLabel());
    check("and turns itself off", await page.$eval("#library-filter-clear", b => b.disabled));
    await closeSheet();
    check("all groups back", await page.$$eval(".library-group-heading", hs => hs.length) > 1);
    check("the page doesn't scroll sideways", await page.evaluate(() => document.documentElement.scrollWidth) <= 390);

    // Nothing matches: the sheet and the list say so.
    await openSheet();
    await pickIn("library-pill-row", "Cardio");
    await pickIn("library-muscle-row", "Neck");
    await t.settle();
    check("nothing left: Show says so", await showLabel() === "No exercises match", await showLabel());
    await page.click("#library-filter-clear");
    await closeSheet();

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
    const builtIn = all.find(e => e.builtIn && e.equipment && !e.unilateral);
    const builtInRow = await row(builtIn.name);
    check("built-in: equipment, no tag", builtInRow && builtInRow.sub === builtIn.equipment && !builtInRow.tag, JSON.stringify(builtInRow));
    // One-sided: "Equipment · One side", the words in green.
    const oneSided = all.find(e => e.builtIn && e.equipment && e.unilateral && e.category === "CHEST");
    const oneRow = await page.evaluate(name => {
        const r = [...document.querySelectorAll(".library-row")].find(x => x.querySelector(".library-name").textContent === name);
        const side = r && r.querySelector(".library-side");
        const probe = document.createElement("span");
        probe.style.color = "var(--action)";
        document.body.appendChild(probe);
        const green = getComputedStyle(probe).color;
        probe.remove();
        return r && { sub: r.querySelector(".library-sub").textContent, green: !!side && getComputedStyle(side).color === green };
    }, oneSided.name);
    check("one-sided built-in: Equipment · One side, in the Custom tag's green",
        oneRow && oneRow.sub === `${oneSided.equipment}·One side` && oneRow.green, JSON.stringify({ name: oneSided.name, oneRow }));
    const oneSidedCount = all.filter(e => e.unilateral).length;
    check("only the one-sided ones say so, every one of them",
        await t.waitFor(n => document.querySelectorAll(".library-row .library-side").length === n, oneSidedCount),
        `${await page.$$eval(".library-row .library-side", x => x.length)} of ${oneSidedCount}`);

    const heading = await page.$eval(".library-group-heading", h => h.textContent.replace(/\s+/g, " ").trim());
    const chest = all.filter(e => e.category === "CHEST").length;
    check("group label with its count", heading === `Chest ${chest}`, heading);
    await t.shot("library-tab");

    // The top is pinned: title, search, filters, eye and + Create Exercise
    // stay put while only the list scrolls under them.
    const create = await page.$eval("#library-create-btn", b => ({
        text: b.textContent, dashed: b.classList.contains("dashed-add-btn"), inHead: !!b.closest(".pinned-head")
    }));
    check("+ Create Exercise is the dashed button in the pinned top", create.text === "+ Create Exercise" && create.dashed && create.inHead,
        JSON.stringify(create));
    const head = () => page.evaluate(() => {
        const el = document.querySelector(".pinned-head");
        const h = el.getBoundingClientRect();
        const [px, py] = getComputedStyle(el).backgroundPosition.split(" ").map(parseFloat);
        const mod = v => ((Math.round(v) % 28) + 28) % 28;
        const under = document.elementFromPoint(window.innerWidth / 2, h.bottom - 4);
        return { top: Math.round(h.top), search: Math.round(document.getElementById("library-search").getBoundingClientRect().top),
                 gridOk: mod(h.left + px) === 0 && mod(h.top + py) === 0, covers: !!under && !!under.closest(".pinned-head") };
    });
    const headTop = await head();
    await page.evaluate(() => { const s = document.getElementById("app-scroll"); s.scrollTop = s.scrollHeight; });
    await t.settle();
    const headEnd = await head();
    check("the top stays put while the list scrolls, nothing showing through",
        headTop.top === 0 && headEnd.top === 0 && headTop.search === headEnd.search && headEnd.gridOk && headEnd.covers,
        JSON.stringify({ headTop, headEnd }));
    await t.shot("library-tab-scrolled");

    // The last row can scroll clear of the tab bar.
    const clear = await page.evaluate(() => {
        const rows = document.querySelectorAll(".library-row");
        const last = rows[rows.length - 1].getBoundingClientRect();
        return Math.round(document.getElementById("bottom-nav").getBoundingClientRect().top - last.bottom);
    });
    check("the last row clears the tab bar", clear >= 0, String(clear));
    await page.evaluate(() => { document.getElementById("app-scroll").scrollTop = 0; });

    // Search finds a built-in by another name it goes by.
    await page.type("#library-search", "ohp");
    check("search by another name: OHP finds Overhead Press",
        await t.waitFor(() => [...document.querySelectorAll(".library-row .library-name")].map(n => n.textContent).join() === "Overhead Press"),
        await page.$$eval(".library-row .library-name", els => els.map(e => e.textContent).join(", ")));
    await page.$eval("#library-search", e => { e.value = ""; e.dispatchEvent(new Event("input")); });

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
