/* New / Edit Exercise as a screen (views/exerciseEdit.js,
   pages/exercise-form.css): no card, small capital labels, drop-downs as
   boxes at the end of their rows, Cancel and the title pinned, Create /
   Save floating in (raised, the page fading under it) only once the name
   and category are in. Cues have a page of their own: a box per cue
   ("Cue #1"...), each with an ✕, + Add cue, Return starts the next one,
   pasted lines split into boxes, up to 10; ‹ Back returns to the form as
   it was, listing the cues, with Edit cues. Saved as one cue a line. */
const { run } = require("./harness.cjs");

run({ prefix: "exform", workoutName: "Form Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;

    // A box low on the form can sit under the fixed Create bar: bring it to the middle first, as a thumb would.
    const tapClear = async sel => {
        await page.evaluate(s => document.querySelector(s).scrollIntoView({ block: "center" }), sel);
        await t.settle();
        await page.click(sel);
    };

    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector("#library-create-btn");
    await t.settle();
    await page.click("#library-create-btn");
    await page.waitForSelector("#exe-cancel-btn");
    await t.settle();

    const look = await page.evaluate(() => {
        const form = getComputedStyle(document.getElementById("exe-form"));
        const label = getComputedStyle(document.querySelector('label[for="exe-name"]'));
        const rows = [...document.querySelectorAll(".exe-row")].map(r => r.querySelector(".exe-row-label").textContent);
        const sections = [...document.querySelectorAll(".exe-section")].map(h => h.textContent);
        return { border: form.borderTopWidth, bg: form.backgroundColor, upper: label.textTransform, rows, sections,
                 cuesBtn: document.getElementById("exe-cues-btn").textContent,
                 cards: [...document.querySelectorAll(".exe-pick-card-label")].map(l => l.textContent),
                 equipment: document.getElementById("exe-equipment-value").textContent,
                 select: !!document.querySelector("#exe-equipment"), textarea: !!document.querySelector("#exe-form textarea") };
    });
    check("the form is on the page, not in a card", look.border === "0px" && look.bg === "rgba(0, 0, 0, 0)", JSON.stringify(look));
    check("labels in small capitals; Logging, Details, Cues headings",
        look.upper === "uppercase" && look.sections.join("|") === "Logging|Details · optional|Cues · optional", look.sections.join("|"));
    check("rows: Logged as, Unilateral, Type; muscles and equipment are boxes",
        look.rows.join("|") === "Logged as|Unilateral|Type" && look.cards.join("|") === "Primary muscle groups|Secondary muscle groups|Equipment"
        && look.equipment === "None" && !look.select, JSON.stringify(look));
    check("cues are a + Add cues button, not a text box", look.cuesBtn === "+ Add cues" && !look.textarea, look.cuesBtn);

    // Create floats in only once the name and category are in.
    const dock = () => page.evaluate(() => {
        const d = document.getElementById("exe-dock"), r = d.getBoundingClientRect();
        const fade = getComputedStyle(document.querySelector("#app-content .picker-fade")).opacity;
        return { shown: d.classList.contains("shown") && getComputedStyle(d).visibility === "visible",
                 gap: Math.round(innerHeight - r.bottom), top: Math.round(r.top), fade };
    });
    const waitStill = () => t.waitFor(() => document.getAnimations().every(a => a.playState !== "running"));
    let d = await dock();
    check("nothing filled in: no Create button, no fade", !d.shown && d.fade === "0", JSON.stringify(d));
    await page.type("#exe-name", "Aaa Form Row");
    await waitStill();
    check("a name alone: still no button", !(await dock()).shown);
    await page.click('[data-category="BACK"]');
    await waitStill();
    d = await dock();
    check("name and category in: Create floats in, raised, the page fading under it",
        d.shown && d.gap >= 30 && d.gap <= 60 && d.fade === "1", JSON.stringify(d));
    await t.shot("exercise-form-dock");
    await page.evaluate(() => document.getElementById("app-scroll").scrollTo(0, 5000));
    await t.settle();
    const lastClear = await page.evaluate(() => document.getElementById("exe-cues-btn").getBoundingClientRect().bottom
        <= document.getElementById("exe-dock").getBoundingClientRect().top);
    check("scrolled down, + Add cues clears the button", lastClear);
    const head = await page.evaluate(() => Math.round(document.querySelector(".exe-head").getBoundingClientRect().top));
    check("Cancel and the title stay pinned", head <= 0, head);
    await page.evaluate(() => document.getElementById("app-scroll").scrollTo(0, 0));
    await tapClear("#exe-primary-btn");
    await page.waitForSelector(".pick-btn");
    await page.evaluate(() => document.querySelector('.pick-btn[data-choice="Lats"]').click());
    await page.click("#pick-back-btn");
    await page.waitForSelector("#exe-primary-btn");

    // Equipment: the same page, one at most.
    await tapClear("#exe-equipment-btn");
    await page.waitForSelector(".pick-btn");
    await t.settle();
    const equipPage = () => page.evaluate(() => ({
        title: document.querySelector(".exh-page-title").textContent,
        all: [...document.querySelectorAll(".pick-btn")].map(b => b.dataset.choice),
        picked: [...document.querySelectorAll(".pick-btn.primary")].map(b => b.dataset.choice),
        key: !!document.querySelector(".pick-key")
    }));
    const tapEquip = e => page.evaluate(x => document.querySelector(`.pick-btn[data-choice="${x}"]`).click(), e);
    let eq = await equipPage();
    check("Equipment opens the same pick page: every item, none picked, no colour key",
        eq.title === "Equipment" && eq.all.length === 14 && eq.all[0] === "Barbell" && eq.picked.length === 0 && !eq.key, JSON.stringify(eq));
    await tapEquip("Barbell");
    await tapEquip("Cable");
    eq = await equipPage();
    check("one at most: Cable takes Barbell's place", eq.picked.join() === "Cable", JSON.stringify(eq.picked));
    await tapEquip("Cable");
    eq = await equipPage();
    check("tapping the picked one clears it", eq.picked.length === 0);
    await tapEquip("Cable");
    await t.shot("exercise-form-01b-equipment");
    await page.click("#pick-back-btn");
    await page.waitForSelector("#exe-equipment-btn");
    check("‹ Back: the box shows it", await page.$eval("#exe-equipment-value", v => v.textContent) === "Cable"
        && !(await page.$eval("#exe-equipment-btn", b => b.classList.contains("unset"))));
    await page.evaluate(() => document.getElementById("app-scroll").scrollTo(0, 5000));
    await t.settle();
    await t.shot("exercise-form-01-filled");

    // The Cues page.
    await tapClear("#exe-cues-btn");
    await page.waitForSelector("#cue-0");
    await t.settle();
    const cuesPage = () => page.evaluate(() => ({
        title: document.querySelector(".exh-page-title").textContent,
        labels: [...document.querySelectorAll(".cue-field .exe-label")].map(l => l.textContent),
        values: [...document.querySelectorAll(".cue-field textarea")].map(b => b.value),
        focused: document.activeElement ? document.activeElement.id : null,
        addShown: !document.getElementById("cues-add-btn").hidden,
        note: !document.getElementById("cues-max-note").hidden,
        barHidden: document.getElementById("bottom-nav").getBoundingClientRect().height === 0
            || getComputedStyle(document.getElementById("bottom-nav")).display === "none"
    }));
    let c = await cuesPage();
    check("+ Add cues opens a Cues page with Cue #1, ready to type, no tab bar",
        c.title === "Cues" && c.labels.join() === "Cue #1" && c.focused === "cue-0" && c.barHidden, JSON.stringify(c));

    await page.type("#cue-0", "Sit tall, chest on the pad.");
    await page.keyboard.press("Enter");
    c = await cuesPage();
    check("Return starts Cue #2 and moves to it", c.labels.join() === "Cue #1,Cue #2" && c.focused === "cue-1"
        && c.values[0] === "Sit tall, chest on the pad.", JSON.stringify(c));
    await page.type("#cue-1", "Throwaway cue.");
    await page.click("#cues-add-btn");
    c = await cuesPage();
    check("+ Add cue adds Cue #3 and moves to it", c.labels.length === 3 && c.focused === "cue-2", JSON.stringify(c));
    await page.type("#cue-2", "Squeeze your shoulder blades.");
    await page.click('.cue-remove-btn[data-index="1"]');
    c = await cuesPage();
    check("✕ removes a cue and the others renumber",
        c.labels.join() === "Cue #1,Cue #2" && c.values.join("|") === "Sit tall, chest on the pad.|Squeeze your shoulder blades.", JSON.stringify(c));

    // A long cue wraps and the box grows; nothing scrolls inside it.
    await page.evaluate(() => {
        const b = document.getElementById("cue-1");
        b.value = "Squeeze your shoulder blades together at the back and hold for a moment before letting the handle go forward again under control.";
        b.dispatchEvent(new Event("input"));
    });
    const grow = await page.evaluate(() => { const b = document.getElementById("cue-1"); return { h: b.clientHeight, s: b.scrollHeight, h0: document.getElementById("cue-0").clientHeight }; });
    check("a long cue's box grows to fit it", grow.h > grow.h0 && grow.s <= grow.h + 1, JSON.stringify(grow));

    // Pasted lines become a box each (blank ones dropped).
    await page.click("#cues-add-btn");
    await page.evaluate(() => {
        const b = document.getElementById("cue-2");
        b.value = "Pasted one\n\nPasted two";
        b.dispatchEvent(new Event("input"));
    });
    c = await cuesPage();
    check("pasted lines split into boxes", c.values.slice(2).join("|") === "Pasted one|Pasted two" && c.focused === "cue-3", JSON.stringify(c.values));
    await page.click("#cues-add-btn");
    await t.settle();
    await t.shot("exercise-form-02-cues");

    // Back: the form as it was, listing the cues; the empty box is dropped.
    await page.click("#cues-back-btn");
    await page.waitForSelector("#exe-cues-btn");
    await t.settle();
    const back = await page.evaluate(() => ({
        name: document.getElementById("exe-name").value,
        back: document.querySelector('[data-category="BACK"]').classList.contains("selected"),
        muscle: document.getElementById("exe-primary-value").textContent,
        list: [...document.querySelectorAll("#exe-cues-preview li")].map(l => l.textContent),
        btn: document.getElementById("exe-cues-btn").textContent
    }));
    check("‹ Back returns to the form as it was, listing the cues, with Edit cues",
        back.name === "Aaa Form Row" && back.back && back.muscle === "Lats" && back.list.length === 4
        && back.list[3] === "Pasted two" && back.btn === "Edit cues", JSON.stringify(back));
    await t.shot("exercise-form-03-back");

    await page.click("#exe-save-btn");
    await page.waitForFunction(() => !document.getElementById("exe-save-btn"));
    await t.settle();
    const listed = (await t.api("GET", "/exercises")).find(e => e.name === "Aaa Form Row");
    const saved = listed && await t.api("GET", `/exercises/${listed.id}`);
    check("created with its equipment", !!saved && saved.equipment === "Cable", saved && saved.equipment);
    check("created with one cue a line", !!saved && !!saved.cues && saved.cues.split("\n").length === 4
        && saved.cues.startsWith("Sit tall, chest on the pad.\nSqueeze your shoulder blades together"), saved && JSON.stringify(saved.cues));

    // Edit: the cues come back as boxes; nothing changed means no Save.
    await page.click('#bottom-nav [data-tab="exercises"]');
    await page.waitForSelector(`.library-row[data-id="${saved.id}"]`);
    await t.settle();
    await page.evaluate(i => document.querySelector(`.library-row[data-id="${i}"]`).click(), saved.id);
    await page.waitForSelector(".page-top .more-btn");
    await t.settle();
    await page.click(".page-top .more-btn");
    await page.waitForSelector(".action-menu-item");
    await page.evaluate(() => [...document.querySelectorAll(".action-menu-item")].find(i => i.textContent === "Edit exercise").click());
    await page.waitForSelector("#exe-cues-btn");
    await t.settle();
    check("Edit: Save changes off until something changes",
        await page.$eval("#exe-save-btn", b => b.disabled && b.textContent === "Save changes"));
    await tapClear("#exe-cues-btn");
    await page.waitForSelector("#cue-0");
    await t.settle();
    c = await cuesPage();
    check("Edit cues shows each saved cue in its own box, nothing focused",
        c.values.length === 4 && c.values[2] === "Pasted one" && !/^cue-/.test(c.focused || ""), JSON.stringify(c));

    // Up to 10.
    for (let i = 0; i < 6; i++) await page.click("#cues-add-btn");
    c = await cuesPage();
    check("at 10 cues + Add cue goes and a note says so", c.labels.length === 10 && !c.addShown && c.note, JSON.stringify(c.labels.length));
    await page.click('.cue-remove-btn[data-index="0"]');
    c = await cuesPage();
    check("below 10, + Add cue is back", c.labels.length === 9 && c.addShown && !c.note);

    await page.click("#cues-back-btn");
    await page.waitForSelector("#exe-cues-btn");
    await t.settle();
    check("removing a cue makes Save changes available", await page.$eval("#exe-save-btn", b => !b.disabled));

    // Cancel with a cue removed asks first.
    await page.click("#exe-cancel-btn");
    await page.waitForSelector(".modal-confirm");
    const ask = await page.$eval(".modal-message", m => m.textContent);
    check("Cancel after a cue change asks first", ask === "Discard unsaved changes?", ask);
    await page.click(".modal-cancel");
    await t.settle();

    await page.click("#exe-save-btn");
    await page.waitForFunction(() => !document.getElementById("exe-save-btn"));
    await t.settle();
    const edited = await t.api("GET", `/exercises/${saved.id}`);
    check("saved without the removed cue", edited.cues.split("\n").length === 3 && !edited.cues.includes("Sit tall"), JSON.stringify(edited.cues));
});
