/* The profile photo (Settings card; views/settings.js, utils/photo.js):
   - no photo: the first letter with a camera badge; tapping opens Add photo
   - Add photo opens the phone's picker; the picture is centre-cropped to a
     256 × 256 JPEG on the phone and saved with the account
   - shown at once after a reload (kept on the device), the server only
     asked whether it changed (304)
   - Change photo / Remove photo; Remove brings the letter back
   - a file that isn't a picture: an error, nothing saved */
const fs = require("fs");
const os = require("os");
const path = require("path");
const { run } = require("./harness.cjs");

run({ prefix: "photo", workoutName: "Photo Day", exercises: 1 }, "#/home", async t => {
    const { page, check } = t;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "photo-test-"));
    const text = sel => page.$eval(sel, e => e.textContent.replace(/\s+/g, " ").trim()).catch(() => null);
    const labels = () => page.$$eval(".action-menu-item", b => b.map(x => x.textContent));
    const choose = label => page.$$eval(".action-menu-item", (b, l) => b.find(x => x.textContent === l).click(), label);
    const avatar = () => page.$eval("#settings-avatar", a => ({
        letter: a.textContent.trim(), img: a.querySelector("img")?.getAttribute("src")?.slice(0, 22) || null
    }));
    const onServer = () => page.evaluate(async () => (await (await import("/src/api.js")).fetchPhoto()) !== null);

    // A wide picture to pick: 800 × 500, as a JPEG file on disk.
    const jpegData = await page.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 800; c.height = 500;
        const g = c.getContext("2d");
        g.fillStyle = "#3366cc"; g.fillRect(0, 0, 800, 500);
        g.fillStyle = "#cc3333"; g.fillRect(150, 0, 500, 500);
        return c.toDataURL("image/jpeg", 0.9).split(",")[1];
    });
    const picture = path.join(dir, "wide.jpg");
    fs.writeFileSync(picture, Buffer.from(jpegData, "base64"));
    const notAPicture = path.join(dir, "notes.jpg");
    fs.writeFileSync(notAPicture, "these are not pixels");

    // (after a reload the app reopens where it was: Settings)
    const openSettings = async () => {
        if (!(await page.$("#settings-avatar-btn"))) await t.tap("#home-settings-btn");
        await page.waitForSelector("#settings-avatar-btn");
        await page.waitForFunction(() => document.getElementById("settings-email").textContent !== "…");
        await t.settle();
    };
    const pick = async (label, file) => {
        await page.click("#settings-avatar-btn");
        await page.waitForSelector(".action-menu-item");
        const [chooser] = await Promise.all([page.waitForFileChooser({ timeout: 5000 }), choose(label)]);
        await chooser.accept([file]);
    };

    // 1. No photo: the letter, the badge, Add photo
    await openSettings();
    let a = await avatar();
    check("no photo: the name's first letter", a.letter === "T" && a.img === null, JSON.stringify(a));
    check("a camera badge on the avatar", await page.$eval(".settings-avatar-badge svg", s => !!s.getClientRects().length));
    await page.click("#settings-avatar-btn");
    await page.waitForSelector(".action-menu-item");
    check("its menu: Add photo", (await labels()).join() === "Add photo", (await labels()).join());
    await page.keyboard.press("Escape");
    await t.settle();

    // 2. Add photo: cropped and shrunk on the phone, then saved
    const put = t.response("PUT", /\/profile\/photo$/);
    await pick("Add photo", picture);
    const sent = await put;
    // (the server refuses over 64 KB, so a 204 means it fitted)
    check("saved: 204, sent as a JPEG", sent.status() === 204 && sent.request().headers()["content-type"] === "image/jpeg",
        `${sent.status()} ${sent.request().headers()["content-type"]}`);
    await page.waitForSelector("#settings-avatar img");
    await t.settle();
    a = await avatar();
    check("the photo shows in the avatar", a.img === "data:image/jpeg;base64", JSON.stringify(a));
    const shape = await page.$eval("#settings-avatar img", i => new Promise(res => {
        const probe = new Image();
        probe.onload = () => {
            const c = document.createElement("canvas"); c.width = probe.width; c.height = probe.height;
            const g = c.getContext("2d"); g.drawImage(probe, 0, 0);
            const [r, , b] = g.getImageData(3, 3, 1, 1).data;
            res({ w: probe.width, h: probe.height, cornerRed: r > 150 && b < 100 });
        };
        probe.src = i.src;
    }));
    check("256 × 256, centre-cropped (the blue sides cut off)", shape.w === 256 && shape.h === 256 && shape.cornerRed, JSON.stringify(shape));
    check("kept on the server", await onServer());
    await t.shot("profile-photo-01-added");

    // 3. After a reload: shown at once from the device; the server only checked
    const check304 = t.response("GET", /\/profile\/photo$/);
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await openSettings();
    check("after a reload: the photo, straight away", (await avatar()).img === "data:image/jpeg;base64");
    check("the server answers 304 (not sent again)", (await check304).status() === 304);

    // 4. Change and Remove
    await page.click("#settings-avatar-btn");
    await page.waitForSelector(".action-menu-item");
    check("with a photo: Change photo, Remove photo", (await labels()).join() === "Change photo,Remove photo", (await labels()).join());
    check("Remove is red", await page.$$eval(".action-menu-item", b => b[1].classList.contains("danger")));
    await t.shot("profile-photo-02-menu");
    const del = t.response("DELETE", /\/profile\/photo$/);
    await choose("Remove photo");
    check("removed: 204", (await del).status() === 204);
    await page.waitForFunction(() => !document.querySelector("#settings-avatar img"));
    a = await avatar();
    check("the letter is back", a.letter === "T" && a.img === null, JSON.stringify(a));
    check("gone from the server", !(await onServer()));
    check("and from the device", await page.evaluate(() => localStorage.getItem("fitness.profilePhoto") === null));

    // 5. A file that isn't a picture: an error, nothing saved
    await pick("Add photo", notAPicture);
    await page.waitForFunction(() => !document.getElementById("settings-notice").hidden, { timeout: 5000 });
    check("not a picture: says so", await text("#settings-notice") === "That file isn't a photo the app can use.",
        await text("#settings-notice"));
    check("…and nothing was saved", !(await onServer()) && (await avatar()).img === null);
    await t.shot("profile-photo-03-not-a-photo");

    fs.rmSync(dir, { recursive: true, force: true });
});
