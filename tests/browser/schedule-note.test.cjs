/* The schedule sheets with the keyboard up (components/scheduleSheets.js
   keepTypingInView): the note focused, then the visible area shrinks as
   the iPhone keyboard comes up; the note stays fully in view above the
   button, and the line saying what will happen hides while typing. */
const { run } = require("./harness.cjs");
run({ prefix: "note", workoutName: "Test", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    await page.setViewport({ width: 390, height: 844 });
    await (await page.createCDPSession()).send("Emulation.setFocusEmulationEnabled", { enabled: true });
    const iso = new Date().toLocaleDateString("en-CA");
    await page.evaluate(() => import("/src/components/scheduleSheets.js").then(m => { window.__p = m.showScheduleModal({ iso: new Date().toLocaleDateString("en-CA"), workouts: [{ id: 1, name: "Test" }], preselectWorkoutId: 1 }); }));
    await page.waitForSelector(".sch-sheet #sched-notes"); await t.settle();
    await page.evaluate(() => document.querySelector(".sch-choice")?.click()); await t.settle();
    // As on an iPhone: the box focused, then the keyboard comes up and the
    // visible area shrinks (to 470px).
    await page.focus("#sched-notes"); await page.keyboard.type("Bring straps");
    await t.settle();
    await page.setViewport({ width: 390, height: 470 });
    await t.settle(); // the sheet scrolls the note into view on the next frame
    const m = await page.evaluate(() => { const b = document.querySelector(".sch-sheet .sheet-body").getBoundingClientRect(), n = document.getElementById("sched-notes").getBoundingClientRect(); return { bodyTop: Math.round(b.top), bodyBottom: Math.round(b.bottom), noteTop: Math.round(n.top), noteBottom: Math.round(n.bottom), summary: getComputedStyle(document.getElementById("sched-summary")).display }; });
    check("note fully in view while typing", m.noteTop >= m.bodyTop && m.noteBottom <= m.bodyBottom, JSON.stringify(m));
    check("summary hidden while typing", m.summary === "none");
    await t.shot("sched-note-typing");
});
