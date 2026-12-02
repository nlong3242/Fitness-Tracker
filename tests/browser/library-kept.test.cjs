/* The exercise library is kept on the device with the server's ETag
   (api.js fetchExercises): after the app is closed and opened again the
   list shows at once, without waiting for the server; the check behind it
   gets an empty 304 when nothing changed; a change made in the app drops
   the kept copy; and logging out removes it. */
const { run, API } = require("./harness.cjs");

run({ prefix: "libkept", workoutName: "Kept Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const KEY = "fitness.exerciseLibrary";
    const stored = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) || "null"), KEY);
    /* The rows once all are drawn: the list draws 100 first, then 100 a
       frame (components/libraryList.js), so a count straight away can be
       short on a slow machine. Done when the count holds for a few frames. */
    const allRows = () => page.evaluate(() => new Promise(resolve => {
        let last = -1, same = 0;
        (function look() {
            const n = document.querySelectorAll(".library-row").length;
            same = n === last ? same + 1 : 0;
            last = n;
            if (same >= 5) resolve(n); else requestAnimationFrame(look);
        })();
    }));
    const openLibrary = async () => {
        await page.click('#bottom-nav [data-tab="exercises"]');
        await page.waitForSelector(".library-row");
    };

    // First visit: loaded from the server and kept with its tag.
    await openLibrary();
    await t.settle();
    const first = await stored();
    check("kept on the device with a tag", !!first && typeof first.etag === "string" && first.list.length > 100,
        first ? `${first.etag} ${first.list.length}` : "nothing kept");
    const rows = await allRows();

    // The server says "unchanged" for that tag (also through CORS, as the iOS app asks).
    const status = await page.evaluate(async (api, etag) => {
        const res = await fetch(`${api}/exercises`, { headers: {
            Authorization: `Bearer ${localStorage.getItem("fitness.authToken")}`, "If-None-Match": etag } });
        return res.status;
    }, API, first.etag);
    check("same tag: 304", status === 304, String(status));

    // App closed and opened again: the list shows while the server is held back.
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    let held = [];
    t.setOnRequest((req, url) => {
        if (req.method() !== "GET" || !/\/exercises$/.test(url)) return false;
        held.push(() => req.continue({ url }));
        return true;
    });
    await page.click('#bottom-nav [data-tab="exercises"]');
    const shown = await page.waitForSelector(".library-row", { timeout: 3000 }).then(() => true, () => false);
    check("after a reload the list shows at once", shown);
    check("while its check is still held", held.length > 0, `${held.length} held`);
    const again = await allRows();
    check("the same rows as before", again === rows, `${again} of ${rows}`);
    t.setOnRequest(() => false);
    held.splice(0).forEach(go => go());
    await t.settle();

    // A change made in the app drops the kept copy; the next load keeps a new one.
    await page.evaluate(async () => {
        const api = await import("./src/api.js");
        await api.createExercise({ name: "Kept Custom Press", category: "CHEST" });
    });
    check("a change in the app drops the kept list", await stored() === null);
    await page.evaluate(async () => (await import("./src/api.js")).fetchExercises());
    const after = await stored();
    check("the next load keeps the new list", !!after && after.etag !== first.etag
        && after.list.some(e => e.name === "Kept Custom Press"));

    // Logging out removes it with the rest of the account's keys.
    await page.evaluate(async () => (await import("./src/auth.js")).clearAccountStorage());
    check("logged out: nothing kept", await stored() === null);
});
