/* The profile photo (Settings card; views/settings.js, utils/photo.js):
   - no photo: the first letter with a camera badge; tapping opens Add photo
   - Add photo opens the phone's picker, then the crop screen (a round
     window over a square; drag to move, the slider to zoom; Cancel or
     Choose: components/photoCrop.js); left as it opens, it's the centre
     square; drawn as a 256 × 256 JPEG on the phone and saved with the
     account
   - moved and zoomed: the saved photo is that part; Cancel saves nothing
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
    // The saved photo's colour at these points (of 256 × 256): "red" / "blue".
    const colours = points => page.$eval("#settings-avatar img", (i, points) => new Promise(res => {
        const probe = new Image();
        probe.onload = () => {
            const c = document.createElement("canvas"); c.width = probe.width; c.height = probe.height;
            const g = c.getContext("2d"); g.drawImage(probe, 0, 0);
            res(points.map(([x, y]) => { const [r, , b] = g.getImageData(x, y, 1, 1).data; return r > b ? "red" : "blue"; }));
        };
        probe.src = i.src;
    }), points);
    // Drags the picture on the crop screen by dx (a finger or the mouse).
    async function drag(dx) {
        const box = await (await page.$("#photo-crop-frame")).boundingBox();
        const x = box.x + box.width / 2, y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        for (let i = 1; i <= 5; i++) await page.mouse.move(x + dx * i / 5, y);
        await page.mouse.up();
    }
    // The crop screen: change() on it, then Choose, and the new photo shown.
    async function cropAndChoose(change) {
        await page.waitForSelector("#photo-crop");
        if (change) await change();
        const put = t.response("PUT", /\/profile\/photo$/);
        const before = await page.$eval("#settings-avatar img", i => i.src).catch(() => null);
        await page.click("#photo-crop-choose");
        await put;
        await page.waitForFunction(b => { const i = document.querySelector("#settings-avatar img"); return i && i.src !== b; }, {}, before);
        await t.settle();
    }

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
    await page.waitForSelector("#photo-crop");
    const screen = await page.evaluate(() => {
        const frame = document.getElementById("photo-crop-frame").getBoundingClientRect();
        const win = getComputedStyle(document.querySelector(".photo-crop-window"));
        return { square: Math.round(frame.width) === Math.round(frame.height) && frame.width > 250,
            round: win.borderRadius === "50%", zoom: !!document.getElementById("photo-crop-zoom"),
            buttons: [...document.querySelectorAll(".photo-crop-actions button")].map(b => b.textContent) };
    });
    check("after picking: the crop screen, a square with a round window, zoom, Cancel and Choose",
        screen.square && screen.round && screen.zoom && JSON.stringify(screen.buttons) === JSON.stringify(["Cancel", "Choose"]), JSON.stringify(screen));
    await t.shot("profile-photo-00-crop");
    await page.click("#photo-crop-choose");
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
    check("256 × 256, left as it opened: the centre square (the blue sides cut off)", shape.w === 256 && shape.h === 256 && shape.cornerRed, JSON.stringify(shape));
    check("kept on the server", await onServer());
    await t.shot("profile-photo-01-added");

    // 3. After a reload: shown at once from the device; the server only checked
    const check304 = t.response("GET", /\/profile\/photo$/);
    await page.reload({ waitUntil: "domcontentloaded" });
    await t.appStarted();
    await openSettings();
    check("after a reload: the photo, straight away", (await avatar()).img === "data:image/jpeg;base64");
    check("the server answers 304 (not sent again)", (await check304).status() === 304);

    // 3b. The crop screen: Cancel saves nothing
    let puts = 0;
    const countPuts = r => { if (r.method() === "PUT" && /\/profile\/photo$/.test(r.url())) puts++; };
    page.on("request", countPuts);
    await pick("Change photo", picture);
    await page.waitForSelector("#photo-crop");
    await page.click("#photo-crop-cancel");
    await page.waitForFunction(() => !document.getElementById("photo-crop"));
    await t.settle();
    page.off("request", countPuts);
    check("Cancel: the crop screen goes, nothing sent, the photo as it was", puts === 0 && (await avatar()).img === "data:image/jpeg;base64");

    // 3c. Moved: dragged right as far as it goes, it shows the picture's left end
    await pick("Change photo", picture);
    await cropAndChoose(() => drag(400));
    let c = await colours([[3, 128], [120, 128]]);
    check("moved: the saved photo starts at the picture's left edge (blue, then red)", JSON.stringify(c) === '["blue","red"]', JSON.stringify(c));

    // 3d. Zoomed in 2× (the slider), then moved the same way: half as much
    // of the picture, so its blue edge reaches further in
    await pick("Change photo", picture);
    await cropAndChoose(async () => {
        await page.$eval("#photo-crop-zoom", s => { s.value = "2"; s.dispatchEvent(new Event("input", { bubbles: true })); });
        await drag(800);
    });
    c = await colours([[3, 128], [120, 128], [240, 128]]);
    check("zoomed 2× and moved: half as much of the picture (blue past 120, then red)", JSON.stringify(c) === '["blue","blue","red"]', JSON.stringify(c));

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
    check("not a picture: says so (no crop screen)", await text("#settings-notice") === "That file isn't a photo the app can use."
        && !(await page.$("#photo-crop")), await text("#settings-notice"));
    check("…and nothing was saved", !(await onServer()) && (await avatar()).img === null);
    await t.shot("profile-photo-03-not-a-photo");

    fs.rmSync(dir, { recursive: true, force: true });
});
