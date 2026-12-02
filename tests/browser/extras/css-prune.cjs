/* Lists, or removes, CSS declarations that do nothing, from usage files
   (see cssUsage.cjs): the baseline's css-usage.json (baseline.test.cjs with
   CSS_USAGE=1) and/or a folder of them (npm test with CSS_USAGE_DIR):
       node extras/css-prune.cjs <usage.json|folder> [...] [--only file.css] [--apply]
   A declaration is dead when every longhand it sets matched an element on
   some screen and changed nothing on any. Rules only in a state (:hover…),
   in an @media that doesn't apply in the test browser, or that matched
   nothing on any screen are never touched, nor declarations a state rule
   on the same element also sets. A rule left empty is removed with it.
   Always follow with the baseline comparison. */
const fs = require("fs");
const path = require("path");
const { merge } = require("./cssUsage.cjs");

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const only = [];
const sources = [];
for (let k = 0; k < args.length; k++) {
    if (args[k] === "--apply") continue;
    if (args[k] === "--only") { only.push(args[++k]); continue; }
    sources.push(args[k]);
}
const usage = {};
for (const src of sources) {
    const files = fs.statSync(src).isDirectory()
        ? fs.readdirSync(src).filter(f => f.endsWith(".json")).map(f => path.join(src, f)) : [src];
    for (const f of files) merge(usage, JSON.parse(fs.readFileSync(f, "utf8")));
}
const STYLES = path.resolve(__dirname, "../../../frontend/styles");

/* The style rules of a stylesheet's text, in source order (as the CSSOM
   numbers them): { sel, open, close, decls: [{ name, start, end }] }.
   start/end cover the declaration's whole line(s) when it stands alone. */
function parse(text) {
    const rules = [];
    let i = 0;
    const skipComment = () => { if (text.startsWith("/*", i)) { i = text.indexOf("*/", i + 2) + 2; return true; } return false; };
    function block() {
        // Reads rules until the matching "}" (or the end).
        while (i < text.length) {
            if (skipComment()) continue;
            const c = text[i];
            if (/\s/.test(c)) { i++; continue; }
            if (c === "}") { i++; return; }
            if (c === "@") {
                const stop = i + /[{;]/.exec(text.slice(i)).index;
                const name = /^@([a-z-]+)/.exec(text.slice(i))[1];
                i = stop + 1;
                if (text[stop] === ";") continue; // @import
                if (name === "media" || name === "supports") { block(); continue; }
                skipBlock(); // @keyframes, @font-face
                continue;
            }
            // A style rule: selector up to "{".
            const open = text.indexOf("{", i);
            const sel = text.slice(i, open).replace(/\/\*[\s\S]*?\*\//g, "").trim();
            i = open + 1;
            const decls = [];
            while (i < text.length) {
                if (skipComment()) continue;
                if (/\s/.test(text[i])) { i++; continue; }
                if (text[i] === "}") break;
                const start = i;
                let j = i, depth = 0, quote = null;
                while (j < text.length) {
                    const ch = text[j];
                    if (quote) { if (ch === quote) quote = null; j++; continue; }
                    if (ch === "\"" || ch === "'") { quote = ch; j++; continue; }
                    if (text.startsWith("/*", j)) { j = text.indexOf("*/", j + 2) + 2; continue; }
                    if (ch === "(") depth++;
                    if (ch === ")") depth--;
                    if (depth === 0 && (ch === ";" || ch === "}")) break;
                    j++;
                }
                const end = text[j] === ";" ? j + 1 : j;
                const name = text.slice(start, text.indexOf(":", start)).trim().toLowerCase();
                decls.push({ name, start, end });
                i = end;
            }
            const close = i;
            i++;
            rules.push({ sel, open, close, decls });
        }
    }
    function skipBlock() {
        let depth = 1;
        while (i < text.length && depth > 0) {
            if (skipComment()) continue;
            if (text[i] === "{") depth++;
            if (text[i] === "}") depth--;
            i++;
        }
    }
    block();
    return rules;
}

const norm = s => s.replace(/\s+/g, "").replace(/["']/g, "").replace(/::?(before|after)/g, ":$1")
    .replace(/\(even\)/g, "(2n)").replace(/\(odd\)/g, "(2n+1)").toLowerCase();
const longhandsOf = name => usage.longhands[name] && usage.longhands[name].length ? usage.longhands[name] : [name];

const STATE = /:(hover|active|focus|focus-visible|focus-within|visited|target)\b/;
const partsOf = sel => sel.split(/,(?![^(]*\))/);
// The classes and ids of a selector part's last compound (the element it styles).
const keysOf = part => part.replace(/::?[a-z-]+(\([^)]*\))?/g, "").trim().split(/[\s>+~]+/).pop().match(/[.#][\w-]+/g) || [];
/* Every rule that applies only in a state (:hover, :active…), from every
   file. A declaration that looks dead is kept when such a rule could style
   the same element (a shared class or id) and sets the same property: it
   may be what wins, or loses, while something is pressed. */
const stateRules = [];
for (const file of Object.keys(usage.files)) {
    const full = path.join(STYLES, file);
    if (!fs.existsSync(full)) continue;
    for (const rule of parse(fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n"))) {
        for (const part of partsOf(rule.sel)) {
            if (!STATE.test(part)) continue;
            stateRules.push({ keys: keysOf(part), props: new Set(rule.decls.flatMap(d => longhandsOf(d.name))) });
        }
    }
}
/* Inherited properties: "no change" may only mean the parent has the same
   value on every screen seen, which needn't hold elsewhere. Never removed
   here; listed for a person. */
const INHERITED = /^(color|font|font-.*|line-height|letter-spacing|word-spacing|text-align|text-align-last|text-indent|text-transform|text-shadow|white-space|white-space-collapse|text-wrap.*|visibility|cursor|pointer-events|list-style.*|quotes|direction|caret-color|tab-size|word-break|overflow-wrap|hyphens|text-rendering|-webkit-font-smoothing|-webkit-text-.*|-webkit-tap-highlight-color|border-collapse|border-spacing|empty-cells|fill.*|stroke.*|color-scheme|accent-color|paint-order|text-underline-.*|text-emphasis.*|orphans|widows|image-rendering|line-break|writing-mode|text-size-adjust|-webkit-text-size-adjust|user-select|-webkit-user-select)$/;
let inheritedKept = 0;
function stateRisk(sel, name) {
    const keys = partsOf(sel).flatMap(keysOf);
    const lh = longhandsOf(name);
    return stateRules.some(r => r.keys.some(k => keys.includes(k)) && lh.some(p => r.props.has(p)));
}

/* Live declarations (ones that changed something somewhere), by longhand:
   [{ file, n, compound }]. Each declaration was judged with every other
   one in place, so two that cover for each other (the same width in two
   rules; an svg's width and height, either giving the other through its
   viewBox) each look dead alone and break together. So a dead declaration
   is only removed when a live one, which stays, sets the same longhand
   with exactly the same selector: a layer re-declaring it. Not a broader
   rule it was there to override, nor a narrower one (.x.small) covering
   only some of its elements, nor one sharing only the last part (".a img"
   and ".b img"). */
const compoundOf = part => part.replace(/::?(before|after)\b/g, (m, w) => "::" + w)
    .replace(/\s*([>+~])\s*/g, "$1").replace(/\s+/g, " ").trim();
const live = new Map();
for (const [file, used] of Object.entries(usage.files)) {
    const full = path.join(STYLES, file);
    if (!fs.existsSync(full)) continue;
    used.forEach((u, n) => {
        if (!u || u.skip) return;
        const parts = partsOf(u.sel).filter(p => !STATE.test(p));
        for (const [p, [, changed]] of Object.entries(u.props)) {
            if (!changed) continue;
            if (!live.has(p)) live.set(p, []);
            for (const part of parts) live.get(p).push({ file, n, compound: compoundOf(part) });
        }
    });
}
function covered(file, n, sel, lh) {
    const parts = partsOf(sel);
    return lh.every(p => parts.every(part => {
        const compound = compoundOf(part);
        return (live.get(p) || []).some(l => !(l.file === file && l.n === n) && l.compound === compound);
    }));
}

let total = 0, kept = 0, uncovered = 0;
for (const [file, used] of Object.entries(usage.files)) {
    if (only.length && !only.some(o => file.endsWith(o))) continue;
    const full = path.join(STYLES, file);
    if (!fs.existsSync(full)) continue;
    const raw = fs.readFileSync(full, "utf8");
    const crlf = raw.includes("\r\n");
    let text = raw.replace(/\r\n/g, "\n");
    const rules = parse(text);
    if (rules.length !== used.length) throw new Error(`${file}: ${rules.length} rules in the text, ${used.length} in the browser`);
    const cuts = []; // [start, end] in text
    const report = [];
    rules.forEach((rule, n) => {
        const u = used[n];
        if (!u || norm(u.sel) !== norm(rule.sel)) throw new Error(`${file} rule ${n}: "${rule.sel}" vs "${u && u.sel}"`);
        if (u.skip || u.partial) return;
        const dead = rule.decls.filter(d => {
            if (d.name.startsWith("--")) return false; // custom properties: judged by hand
            const lh = longhandsOf(d.name).filter(p => u.props[p]);
            if (!(lh.length > 0 && lh.every(p => u.props[p][0] === 1 && u.props[p][1] === 0))) return false;
            if (stateRisk(rule.sel, d.name)) { kept++; return false; }
            if (longhandsOf(d.name).every(p => INHERITED.test(p))) { inheritedKept++; return false; }
            if (!covered(file, n, rule.sel, lh)) { uncovered++; return false; }
            return true;
        });
        if (!dead.length) return;
        const line = text.slice(0, rule.open).split("\n").length;
        report.push(`  ${file}:${line}  ${rule.sel.replace(/\s+/g, " ")}  { ${dead.map(d => d.name).join(", ")} }${dead.length === rule.decls.length ? "  (whole rule)" : ""}`);
        total += dead.length;
        if (dead.length === rule.decls.length) {
            // The whole rule, from the start of its selector's line to the
            // end of its "}" line, plus one blank line after it.
            let s = text.lastIndexOf("\n", text.lastIndexOf(rule.sel.split("\n")[0], rule.open)) + 1;
            let e = text.indexOf("\n", rule.close) + 1 || text.length;
            if (text[e] === "\n") e++;
            cuts.push([s, e]);
        } else {
            for (const d of dead) {
                // The declaration's own line(s) when alone on them.
                const ls = text.lastIndexOf("\n", d.start - 1) + 1;
                const le = text.indexOf("\n", d.end);
                const alone = text.slice(ls, d.start).trim() === "" && text.slice(d.end, le).trim() === "";
                cuts.push(alone ? [ls, le + 1] : [d.start, d.end]);
            }
        }
    });
    if (report.length) console.log(`${file}:\n${report.join("\n")}`);
    if (apply && cuts.length) {
        cuts.sort((a, b) => b[0] - a[0]);
        for (const [s, e] of cuts) text = text.slice(0, s) + text.slice(e);
        fs.writeFileSync(full, crlf ? text.replace(/\n/g, "\r\n") : text);
    }
}
console.log(`\n${total} dead declaration(s)${apply ? " removed" : ""}; kept for a person: ${kept} that a :hover/:active rule on the same element also sets, ${inheritedKept} inherited, ${uncovered} with no live rule setting the same thing on that element.`);
