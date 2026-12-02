/* Which CSS declarations do anything (Refactor Plan.md, dead CSS).

   usage(page) runs in the page as it is: for every style rule of the app's
   own stylesheets whose selector matches something on screen, it takes
   each declared property (as longhands) out in turn, reads that property's
   computed value on the matched elements (or their ::before/::after), and
   puts it back. A declaration that changes no element's value here does
   nothing on this screen. merge() adds one screen's answer to the total;
   a declaration that matched somewhere and never changed anything is dead
   on every screen the baseline visits.

   Not judged here (left for a person): rules that only apply in a state
   (:hover, :active, :focus…), other pseudo-elements, and @media blocks
   that don't apply in the test browser. Rules are numbered per file in
   source order, as css-prune.cjs counts them in the text. */

function usage(page) {
    return page.evaluate(() => {
        const STATE = /:(hover|active|focus|focus-visible|focus-within|visited|target)\b/;
        const PSEUDO = /::?(before|after)\b/;
        const OTHER_PSEUDO = /::[a-z-]+/;
        const out = {}; // href -> [{ n, sel, media, skip?, props: { prop: [matched, used] } }]
        const files = [];
        // Motion is never judged (it would only show while moving), and is
        // held still while measuring, so taking a property out and putting
        // it back starts no transition under a test.
        const MOTION = /^(transition|animation|will-change)/;
        const still = document.createElement("style");
        still.textContent = "*, *::before, *::after { transition: none !important; }";
        document.head.appendChild(still);
        const stillSheet = still.sheet;
        (function walkSheets(list) {
            for (const sheet of list) {
                let rules;
                try { rules = sheet.cssRules; } catch (e) { continue; }
                files.push([sheet, rules]);
                for (const r of rules) if (r instanceof CSSImportRule && r.styleSheet) walkSheets([r.styleSheet]);
            }
        })(document.styleSheets);

        for (const [sheet, rules] of files) {
            if (sheet === stillSheet) continue;
            const href = sheet.href || "";
            if (!/\/styles\//.test(href)) continue;
            const file = href.replace(/^.*\/styles\//, "");
            const list = out[file] = [];
            let n = 0;
            (function walk(rs, media) {
                for (const r of rs) {
                    if (r instanceof CSSMediaRule) {
                        // The first condition that doesn't apply here, if any.
                        walk(r.cssRules, media || (matchMedia(r.conditionText).matches ? null : r.conditionText));
                        continue;
                    }
                    if (r instanceof CSSSupportsRule) { walk(r.cssRules, media); continue; }
                    if (!(r instanceof CSSStyleRule)) continue;
                    const entry = { n: n++, sel: r.selectorText, props: {} };
                    list.push(entry);
                    if (media) { entry.skip = "media " + media; continue; }
                    // A selector list: each part on its own, as each part may
                    // match different elements (and one may be a state).
                    const parts = r.selectorText.split(/,(?![^(]*\))/).map(s => s.trim());
                    const targets = [];
                    let skipped = 0;
                    for (const part of parts) {
                        if (STATE.test(part)) { skipped++; continue; }
                        const pseudo = (part.match(PSEUDO) || [])[0];
                        const base = part.replace(PSEUDO, "");
                        if (OTHER_PSEUDO.test(base)) { skipped++; continue; }
                        let els;
                        try { els = document.querySelectorAll(base || "*"); } catch (e) { skipped++; continue; }
                        for (const el of els) {
                            if (pseudo) {
                                const c = getComputedStyle(el, pseudo).content;
                                if (!c || c === "none" || c === "normal") continue;
                            }
                            targets.push([el, pseudo ? "::" + pseudo.replace(/^:+/, "") : null]);
                            if (targets.length >= 60) break;
                        }
                    }
                    if (skipped === parts.length) { entry.skip = "state"; continue; }
                    if (skipped) entry.partial = true;
                    // Put back from the rule's whole text: a shorthand with a
                    // var() in it has no longhand values to put back one by one.
                    const saved = r.style.cssText;
                    const props = [...r.style];
                    for (const prop of props) {
                        if (MOTION.test(prop)) { entry.props[prop] = [1, 1]; continue; }
                        if (!targets.length) { entry.props[prop] = [0, 0]; continue; }
                        const before = targets.map(([el, ps]) => getComputedStyle(el, ps).getPropertyValue(prop));
                        r.style.removeProperty(prop);
                        const changed = targets.some(([el, ps], k) => getComputedStyle(el, ps).getPropertyValue(prop) !== before[k]);
                        r.style.cssText = saved;
                        entry.props[prop] = [1, changed ? 1 : 0];
                    }
                }
            })(rules, null);
        }
        // Shorthands as their longhands, so a source "border: …" can be
        // judged by the longhands above.
        const SHORT = ["margin", "padding", "border", "border-top", "border-right", "border-bottom", "border-left",
            "border-width", "border-style", "border-color", "border-radius", "background", "font", "flex", "flex-flow",
            "gap", "inset", "outline", "overflow", "transition", "animation", "grid-template", "grid-template-areas",
            "grid-area", "grid-column", "grid-row", "place-items", "place-content", "place-self", "text-decoration",
            "list-style", "columns", "border-block", "border-inline", "margin-block", "margin-inline", "padding-block",
            "padding-inline", "inset-block", "inset-inline", "outline", "mask", "text-emphasis", "scroll-margin",
            "scroll-padding", "container", "border-image", "white-space", "-webkit-text-stroke", "overscroll-behavior"];
        const longhands = {};
        const d = document.createElement("div");
        for (const s of SHORT) {
            d.removeAttribute("style");
            d.style.setProperty(s, "initial");
            longhands[s] = [...d.style];
        }
        still.remove();
        return { files: out, longhands };
    });
}

/* Adds one screen's answer to the running total. */
function merge(total, one) {
    total.longhands = one.longhands;
    total.files = total.files || {};
    for (const [file, rules] of Object.entries(one.files)) {
        const t = total.files[file] = total.files[file] || [];
        for (const r of rules) {
            const e = t[r.n] = t[r.n] || { n: r.n, sel: r.sel, props: {} };
            if (r.skip) e.skip = r.skip;
            if (r.partial) e.partial = true;
            for (const [p, [m, u]] of Object.entries(r.props)) {
                const was = e.props[p] || [0, 0];
                e.props[p] = [was[0] | m, was[1] | u];
            }
        }
    }
    return total;
}

module.exports = { usage, merge };
