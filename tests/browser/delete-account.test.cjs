/* Settings → Delete account (views/settings.js renderDeleteAccountPage):
   a red row opens a page saying what goes, asking for the password; a
   wrong one shows the server's message and deletes nothing; the right
   one, after an "are you sure", deletes the account and lands on the
   login page with nothing of it left on the device. */
const { run, API } = require("./harness.cjs");

run({ prefix: "delacct", workoutName: "Delete Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const me = await t.api("GET", "/auth/me");

    await page.evaluate(() => { location.hash = "#/settings"; });
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#settings-delete-btn");
    await t.settle();
    check("a red Delete account row under Account",
        await page.$eval("#settings-delete-btn", b => b.classList.contains("danger") && /Delete account/.test(b.textContent)));

    await page.click("#settings-delete-btn");
    await page.waitForSelector("#delete-form");
    await t.settle();
    check("its own page, on its own route", await page.evaluate(() => location.hash) === "#/settings/delete-account");
    check("says what goes", /can't be undone/.test(await page.$eval(".delete-account-warning", p => p.textContent)));
    check("the field like Log in: a small capital label, Show as a word inside the box", await page.evaluate(() => {
        const label = document.querySelector("#delete-form .onb-label");
        const show = document.getElementById("delete-show");
        const box = document.getElementById("delete-password").getBoundingClientRect(), r = show.getBoundingClientRect();
        return !!label && getComputedStyle(label).textTransform === "uppercase" && show.classList.contains("onb-show")
            && !show.classList.contains("btn-secondary") && r.left >= box.left && r.right <= box.right;
    }));
    await t.shot("delete-account-page");

    // Reload keeps the page.
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await page.waitForSelector("#delete-form");
    check("a reload stays on it", true);

    // No password: asks for it.
    await page.click("#delete-submit");
    await t.settle();
    check("needs the password", await page.$eval("#delete-error", e => !e.hidden && /required/.test(e.textContent)));

    // Wrong password: the server's message, nothing deleted.
    await page.type("#delete-password", "not-my-password");
    await page.click("#delete-submit");
    await page.waitForSelector(".modal-confirm");
    await page.click(".modal-confirm");
    await page.waitForFunction(() => /incorrect/i.test(document.getElementById("delete-error").textContent));
    check("a wrong password says so", true);
    check("and the account is still there", (await t.api("GET", "/auth/me")).id === me.id);

    // Cancel on the "are you sure" keeps everything.
    await page.click("#delete-password", { clickCount: 3 });
    await page.type("#delete-password", "password123");
    await page.click("#delete-submit");
    await page.waitForSelector(".modal-cancel");
    await page.click(".modal-cancel");
    await t.settle();
    check("Cancel deletes nothing", (await t.api("GET", "/auth/me")).id === me.id);

    // The right password: gone, and the login page shows.
    await page.click("#delete-submit");
    await page.waitForSelector(".modal-confirm");
    await page.click(".modal-confirm");
    await page.waitForSelector("#auth-email", { timeout: 10000 });
    await t.settle();
    check("lands on the login page", true);
    check("no login token left on the device", await page.evaluate(() => Object.keys(localStorage).every(k => !/token/i.test(k))));
    const login = await fetch(`${API}/auth/login`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: me.email, password: "password123" })
    });
    check("the account can't log in any more", login.status === 401, String(login.status));
});
