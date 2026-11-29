/* Settings › Change password (views/settings.js), laid out like the Log in
   card: small capital labels, Show / Hide as a pink word inside each box
   (the new password's covers its confirmation too), "At least 8
   characters." under the new one, and the note about other devices above
   the button. A problem is said in the order it'd be fixed; a good change
   goes back to Settings saying so. */
const { run } = require("./harness.cjs");

run({ prefix: "chpw", workoutName: "Pw Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    await page.evaluate(() => { location.hash = "#/settings/password"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#password-form");
    await t.settle();

    const look = await page.evaluate(() => ({
        labels: [...document.querySelectorAll("#password-form .onb-label")].map(l => getComputedStyle(l).textTransform),
        shows: [...document.querySelectorAll("#password-form .onb-show")].map(b => b.textContent),
        chunky: !!document.querySelector("#password-form .btn-secondary"),
        inside: [...document.querySelectorAll("#password-form .onb-show")].every(b => {
            const r = b.getBoundingClientRect(), box = b.parentElement.querySelector("input").getBoundingClientRect();
            return r.left >= box.left && r.right <= box.right;
        }),
        hint: document.querySelector("#password-new").closest(".auth-field").querySelector(".auth-hint").textContent,
        note: document.querySelector(".password-note").textContent,
        noteAbove: document.querySelector(".password-note").nextElementSibling.id === "password-submit",
        fits: document.documentElement.scrollWidth <= 390
    }));
    check("labels in small capitals, like Log in", look.labels.length === 3 && look.labels.every(x => x === "uppercase"), JSON.stringify(look.labels));
    check("Show as a word inside each box, no chunky buttons", look.shows.join() === "Show,Show" && look.inside && !look.chunky, JSON.stringify(look));
    check("the hint and the note", look.hint === "At least 8 characters." && look.note === "Your other devices will be logged out." && look.noteAbove);
    check("fits at 390px", look.fits);
    await t.shot("password-01-page");

    // Show on the new password shows both it and the confirmation
    await page.type("#password-new", "newpass123");
    await page.type("#password-confirm", "newpass123");
    await page.click("#password-show-new");
    const shown = await page.evaluate(() => ({
        next: document.getElementById("password-new").type,
        confirm: document.getElementById("password-confirm").type,
        current: document.getElementById("password-current").type,
        label: document.getElementById("password-show-new").textContent
    }));
    check("Show: the new password and its confirmation, not the current one",
        shown.next === "text" && shown.confirm === "text" && shown.current === "password" && shown.label === "Hide", JSON.stringify(shown));
    await t.shot("password-02-shown");

    // A problem: the first one to fix
    await page.click("#password-submit");
    await t.settle();
    check("no current password: says so", (await page.$eval("#password-error", e => e.textContent)) === "Current password is required.");
    check("…and the passwords are dots again", (await page.$eval("#password-new", e => e.type)) === "password");

    // A good change: back to Settings, saying so
    await page.type("#password-current", "password123");   // the harness account's
    await page.click("#password-submit");
    await page.waitForSelector("#settings-notice:not([hidden])");
    check("changed: Settings says so", /Password changed/.test(await page.$eval("#settings-notice", e => e.textContent)));
});
