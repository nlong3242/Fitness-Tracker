/* What the set-video scripts share, next to healthStub.cjs (which owns
   window.__videoStub, the stand-in for the phone's SetVideo plugin):

     const { videoKit } = require("./setVideoKit.cjs");
     const me = await t.api("GET", "/auth/me");
     const { K, ROWS, stub, menu, pick } = videoKit(t, me);

   K(setId): a set's video key, which names the account: "a<id>-<set>" (the
     phone's contract, utils/setVideo.js).
   ROWS: the live card's set rows; row(n) the nth.
   stub(): a copy of the stub's state; setStub(patch) changes it.
   menu(n): opens live row n's ⋮ → its labels; pick(label) taps one and
     waits for the page to settle; modal(button) answers the dialog → its
     message.
   logSetInRow(n, w, r): types weight and reps into row n (one that is there
     already, unlike t.logSet, which adds one) → the saved set.
   V(fn, ...args): fn(V, ...args) in the page, V = utils/setVideo.js (the
     same module the app has). */
function videoKit(t, me) {
    const { page } = t;
    const ROWS = ".exercise-card.active .set-input-row";
    const row = async n => (await page.$$(ROWS))[n];
    return {
        K: id => `a${me.id}-${id}`,
        ROWS,
        row,
        stub: () => page.evaluate(() => JSON.parse(JSON.stringify(window.__videoStub || {}))),
        setStub: patch => page.evaluate(p => Object.assign(window.__videoStub, p), patch),
        async menu(n) {
            await (await row(n)).$eval(".set-input-more", b => b.click());
            await page.waitForSelector(".action-menu");
            return t.menuLabels();
        },
        async pick(label) {
            await t.menuPick(label);
            await t.settle();
        },
        async modal(button) {
            await page.waitForSelector(".modal-overlay");
            const text = await page.$eval(".modal-message", m => m.textContent);
            await page.$$eval(".modal-overlay button", (bs, label) => bs.find(b => b.textContent === label).click(), button);
            await t.settle();
            return text;
        },
        async logSetInRow(n, w, r) {
            const it = await row(n);
            await (await it.$(".weight-input")).type(String(w));
            await (await it.$(".reps-input")).type(String(r));
            const posted = t.response("POST", /\/sets\?exerciseId=/);
            await page.evaluate(() => document.activeElement.blur());
            const set = await (await posted).json();
            await t.settle();
            return set;
        },
        V: (fn, ...args) => page.evaluate(async (src, args) => {
            const mod = await import(new URL("src/utils/setVideo.js", location.href).href);
            return new Function("V", "args", "return (" + src + ")(V, ...args)")(mod, args);
        }, fn.toString(), args)
    };
}

module.exports = { videoKit };
