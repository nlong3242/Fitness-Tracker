/* Compares two folders written by extras/baseline.test.cjs:
       node extras/baseline-compare.cjs <before> <after>
   Prints every file that's missing, added or different (for text, the
   first differing lines; for pictures, how many pixels differ and a diff
   picture <name>.diff.png in <after>). Exits 1 if anything differs. */
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const [A, B] = process.argv.slice(2);
if (!A || !B) { console.error("usage: node baseline-compare.cjs <before> <after>"); process.exit(2); }

const list = dir => fs.readdirSync(dir, { recursive: true })
    .map(f => String(f).split(path.sep).join("/"))
    .filter(f => fs.statSync(path.join(dir, f)).isFile() && !f.endsWith(".diff.png"));

/* PNG → { width, height, rgba } for the 8-bit RGB(A), non-interlaced
   pictures Chrome writes. Enough to count differing pixels. */
function readPng(file) {
    const buf = fs.readFileSync(file);
    let pos = 8, width, height, colorType, idat = [];
    while (pos < buf.length) {
        const len = buf.readUInt32BE(pos), type = buf.toString("ascii", pos + 4, pos + 8);
        const data = buf.subarray(pos + 8, pos + 8 + len);
        if (type === "IHDR") { width = data.readUInt32BE(0); height = data.readUInt32BE(4); colorType = data[9]; }
        if (type === "IDAT") idat.push(data);
        pos += 12 + len;
    }
    const bpp = colorType === 6 ? 4 : 3;
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = width * bpp, out = Buffer.alloc(width * height * 4);
    let prev = Buffer.alloc(stride);
    for (let y = 0; y < height; y++) {
        const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
        for (let x = 0; x < stride; x++) {
            const a = x >= bpp ? line[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
            const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
            line[x] = (line[x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
        }
        for (let x = 0; x < width; x++) {
            for (let k = 0; k < 3; k++) out[(y * width + x) * 4 + k] = line[x * bpp + k];
            out[(y * width + x) * 4 + 3] = bpp === 4 ? line[x * bpp + 3] : 255;
        }
        prev = line;
    }
    return { width, height, rgba: out };
}

function writePng(file, width, height, rgba) {
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = b => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
        const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
        const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
        return Buffer.concat([len, td, c]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
    const raw = Buffer.alloc(height * (width * 4 + 1));
    for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
    fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

function comparePng(name) {
    const a = readPng(path.join(A, name)), b = readPng(path.join(B, name));
    if (a.width !== b.width || a.height !== b.height) return `size ${a.width}×${a.height} → ${b.width}×${b.height}`;
    const diff = Buffer.from(b.rgba);
    let n = 0;
    for (let i = 0; i < a.rgba.length; i += 4) {
        // Off by a few steps (out of 255): the browser's rounding (a shadow's edge
        // came out 1 lighter in two runs of the same code), not a change.
        const same = [0, 1, 2].every(k => Math.abs(a.rgba[i + k] - b.rgba[i + k]) <= 4);
        if (!same) { n++; diff[i] = 255; diff[i + 1] = 0; diff[i + 2] = 255; diff[i + 3] = 255; }
        else diff[i + 3] = 60; // the rest faded
    }
    if (!n) return null;
    writePng(path.join(B, name.replace(/\.png$/, ".diff.png")), a.width, a.height, diff);
    return `${n} pixel(s) differ (see ${name.replace(/\.png$/, ".diff.png")})`;
}

function compareText(name) {
    const a = fs.readFileSync(path.join(A, name), "utf8").split("\n");
    const b = fs.readFileSync(path.join(B, name), "utf8").split("\n");
    const out = [];
    const max = Math.max(a.length, b.length);
    let shown = 0;
    for (let i = 0; i < max && shown < 8; i++) {
        if (a[i] === b[i]) continue;
        shown++;
        if (name.endsWith(".css.txt") && a[i] && b[i]) {
            // Name the element and only the properties that changed.
            const [at, la] = a[i].split("\t"), [bt, lb] = b[i].split("\t");
            const pa = new Map((la || "").split("; ").map(p => [p.split(":")[0], p]));
            const changed = (lb || "").split("; ").filter(p => pa.get(p.split(":")[0]) !== p);
            out.push(at === bt ? `  ${at}\n     ${changed.map(p => `${pa.get(p.split(":")[0])} → ${p}`).join("\n     ")}`
                : `  line ${i + 1}: element ${at} → ${bt}`);
        } else out.push(`  line ${i + 1}:\n   - ${(a[i] ?? "(none)").slice(0, 300)}\n   + ${(b[i] ?? "(none)").slice(0, 300)}`);
    }
    const total = a.filter((x, i) => x !== b[i]).length + Math.max(0, b.length - a.length);
    return out.length ? `${total} line(s) differ\n${out.join("\n")}` : null;
}

const before = new Set(list(A)), after = new Set(list(B));
let problems = 0;
for (const f of [...before].sort()) {
    if (!after.has(f)) { console.log(`MISSING  ${f}`); problems++; continue; }
    const same = fs.readFileSync(path.join(A, f)).equals(fs.readFileSync(path.join(B, f)));
    if (same) continue;
    const why = f.endsWith(".png") ? comparePng(f) : compareText(f);
    if (why) { console.log(`DIFF     ${f}: ${why}`); problems++; }
}
for (const f of [...after].sort()) if (!before.has(f)) { console.log(`ADDED    ${f}`); problems++; }
console.log(problems ? `\n${problems} difference(s) in ${before.size} file(s).` : `\nNo differences in ${before.size} file(s).`);
process.exit(problems ? 1 : 0);
