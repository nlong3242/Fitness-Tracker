import { pixelArt } from "../../utils/pixelArt.js";

/* Home's pictures: the pixel icons of the tiles and rows, and the small
   glyphs. */

// The ▶ on a Start button (components/big-buttons.css .play-glyph).
export const PLAY = `<svg class="play-glyph" viewBox="0 0 10 12" aria-hidden="true"><path d="M0 0v12l10-6z"/></svg>`;

// A digital bathroom scale from above: rounded corners, a readout at the
// top with pink digits, and two foot pads.
export const SCALE = pixelArt([
    "..oooooooooooo..",
    ".offffffffffffo.",
    "offfoooooooofffo",
    "offfodndnndofffo",
    "offfoooooooofffo",
    "offffffffffffffo",
    "offsssffffsssffo",
    "offsssffffsssffo",
    "offsssffffsssffo",
    "offsssffffsssffo",
    ".offffffffffffo.",
    "..oooooooooooo..",
], { o: "#3B2723", f: "#E8B4A4", s: "#D29C8B", d: "#FFFDF8", n: "#B8665A" }, "home-tile-icon");

// A running shoe, toe to the right: a padded heel collar, the tongue the
// highest point, laces stepping down to a rounded toe, forward-leaning
// stripes, a deeper rose along the bottom and heel, and a chunky off-white
// sole. 12 pixels tall like the scale, so the two tiles share a pixel size.
export const SNEAKER = pixelArt([
    "........oooo............",
    ".oooo..ollllo...........",
    "olllloooffllwoo.........",
    "omfffffffffwflwoo.......",
    "omfffnfffnfffwflwoo.....",
    "ommfnfffnffffffffffoo...",
    "ommnmmmnmmmmmmmmmmmmmmo.",
    "osssssssssssssssssssssso",
    "oWWWWWWWWWWWWWWWWWWWWWWo",
    "oWWeWWWeWWWeWWWeWWWeWWWo",
    ".oWWWWWWWWWWWWWWWWWWWWo.",
    "..oooooooooooooooooooo..",
], { o: "#3B2723", f: "#E8B4A4", l: "#F2CDBF", m: "#CC8B78", s: "#D29C8B", n: "#B8665A", w: "#FBF5EA",
     W: "#F7EFE6", e: "#E6D3C2" }, "home-tile-icon");

// Settings: a line gear in the tab bar icons' style, 8 squared teeth
// round a ring with a hole in the middle, drawn from points so it's even.
export const GEAR = (() => {
    const pts = [];
    for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        for (const [da, r] of [[-0.30, 7.2], [-0.20, 9.6], [0.20, 9.6], [0.30, 7.2]]) {
            pts.push([12 + r * Math.cos(a + da), 12 + r * Math.sin(a + da)].map(n => n.toFixed(2)).join(" "));
        }
    }
    return `<svg class="home-gear" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M${pts.join(" L")} Z"/><circle cx="12" cy="12" r="3"/></svg>`;
})();

// A soft sprig after the wordmark: two round pink buds and sage leaves,
// edged in darker pink and green rather than the dark outline. Drawn
// leaning left, towards the wordmark.
export const SPRIG = pixelArt([
    "......rrr...",
    ".....rPPpr..",
    ".....rPppr..",
    "......rrr...",
    ".rrr...s....",
    "rPPpr..s....",
    "rPppr.s.....",
    ".rrrsssLL...",
    "......sLlL..",
    ".LL..s.LlL..",
    "LlLLs...LL..",
    ".LlLs.......",
    "..LLs.LL....",
    "....sLlLL...",
    "....s.LL....",
    "....s.......",
].map(row => [...row].reverse().join("")),
{ r: "#C98275", P: "#F6D3CB", p: "#E8A99C", l: "#A9C795", L: "#6E9460", s: "#6E9460" }, "home-sprig");

// The streak's flame.
export const FLAME = pixelArt([
    "...o....",
    "..ofo...",
    "..offo..",
    ".offfo.o",
    ".offyfoo",
    "offyyffo",
    "ofyyyyfo",
    "offyyffo",
    ".oooooo.",
], { o: "#3B2723", f: "#D29C8B", y: "#F8E0D7" }, "home-flame");

// The card's heading icon.
export const DUMBBELL = pixelArt([
    ".oo........oo.",
    "offo......offo",
    "offooooooooffo",
    "offffffffffffo",
    "offooooooooffo",
    "offo......offo",
    ".oo........oo.",
], { o: "#3B2723", f: "#E8B4A4" }, "home-card-icon");

// Latest PR: rose cup with handles, a highlight, stem and base.
export const TROPHY = pixelArt([
    "..oooooooooo..",
    "ooooffffffoooo",
    "o..offffffo..o",
    "o..offwfffo..o",
    ".o.offwfffo.o.",
    "..ooffffffoo..",
    "....offffo....",
    ".....offo.....",
    ".....offo.....",
    "...oooooooo...",
    "...offffffo...",
    "...oooooooo...",
], { o: "#3B2723", f: "#E8B4A4", w: "#FFFDF8" }, "home-row-icon");

// Last session: a calendar page, rose header with two rings, sage tick.
export const CAL_DONE = pixelArt(grid(14, 12, set => {
    for (let x = 0; x < 14; x++) { set(x, 1, "o"); set(x, 4, "o"); set(x, 11, "o"); }
    for (let y = 1; y < 12; y++) { set(0, y, "o"); set(13, y, "o"); }
    for (let y = 2; y <= 3; y++) for (let x = 1; x <= 12; x++) set(x, y, "r");
    for (let y = 5; y <= 10; y++) for (let x = 1; x <= 12; x++) set(x, y, "c");
    for (const x of [3, 10]) { set(x, 0, "o"); set(x, 2, "o"); }
    for (const [x, y] of [[3, 7], [4, 8], [5, 9], [6, 8], [7, 7], [8, 6], [9, 5]]) {
        set(x, y, "g");
        if (y + 1 <= 10) set(x, y + 1, "g");
    }
}), { o: "#3B2723", r: "#E8B4A4", c: "#FFFDF8", g: "#3F6E38" }, "home-row-icon");

// A w × h pixel grid painted by set(x, y, colourKey), as pixelArt rows.
function grid(w, h, paint) {
    const g = Array.from({ length: h }, () => Array(w).fill("."));
    paint((x, y, c) => { g[y][x] = c; });
    return g.map(row => row.join(""));
}

// The tick on a done day's badge.
export const CHECK = `<svg class="home-check" viewBox="0 0 10 8" aria-hidden="true"><path d="M1 4l3 3 5-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square"/></svg>`;
