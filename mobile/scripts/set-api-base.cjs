#!/usr/bin/env node
/* Writes the backend address into the copy of the front end bundled into
   the iOS app. Run it after `npx cap sync ios` (the GitHub Actions
   workflow .github/workflows/ios-testflight.yml does, as does the older
   codemagic.yaml):

     API_BASE=https://<server> node scripts/set-api-base.cjs
     API_BASE=http://<pc tailnet ip>:8080 APP_DEBUG_BUILD=true node scripts/set-api-base.cjs

   It edits ios/App/App/public (made by `cap sync`, git-ignored), never
   ../frontend, so the repo's files stay as they are.

   - frontend/src/config.js: its one-line NATIVE_BUILD gets the address and
     whether this is a dev build (only a dev build honours the
     fitness.apiBase override).
   - index.html: the app gets no server headers, so its copy needs its own
     Content-Security-Policy. With none in the page (the web build relies
     on the server's header), a strict one with the address's origin in
     connect-src is inserted in <head>, before the first stylesheet or
     script. With one already there, the origin fills its
     "__NATIVE_API_ORIGIN__" placeholder or is added to its connect-src.
     Running it again changes nothing.

   A release build must use https://; a dev build may use http:// (the
   Debug Info.plist lets only the PC through ATS). Fails loudly rather
   than shipping an app with no address. */
const fs = require("fs");
const path = require("path");

const PUBLIC = path.join(__dirname, "..", "ios", "App", "App", "public");
const debug = /^(1|true|yes)$/i.test(process.env.APP_DEBUG_BUILD || "");
const raw = (process.env.API_BASE || "").trim();

function fail(msg) {
    console.error(`set-api-base: ${msg}`);
    process.exit(1);
}

if (!raw) fail("API_BASE is not set (e.g. https://<staging or production server>).");
if (/__|[<>]|placeholder|\.invalid\b/i.test(raw)) fail(`API_BASE is still a placeholder (${raw}). Set the repository's API_BASE_PRODUCTION / API_BASE_STAGING secret (or Codemagic's API_BASE).`);

let url;
try {
    url = new URL(raw);
} catch (e) {
    fail(`API_BASE is not a URL: ${raw}`);
}
if (url.protocol !== "https:" && !(debug && url.protocol === "http:")) {
    fail(`API_BASE must be https:// for a release build (got ${url.protocol}//).`);
}
if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    fail(`API_BASE must be just an origin like https://host, with no path (got ${raw}).`);
}
const apiBase = url.origin; // no trailing slash: api.js appends "/auth/…"

// config.js
const configPath = path.join(PUBLIC, "src", "config.js");
if (!fs.existsSync(configPath)) fail(`${configPath} not found. Run \`npx cap sync ios\` first.`);
const config = fs.readFileSync(configPath, "utf8");
const line = /^const NATIVE_BUILD = \{[^\n]*\};[ \t]*\r?$/m;
const matches = config.match(new RegExp(line.source, "gm")) || [];
if (matches.length !== 1) fail(`expected one "const NATIVE_BUILD = { … };" line in config.js, found ${matches.length}.`);
const replacement = `const NATIVE_BUILD = ${JSON.stringify({ apiBase, debug })};`;
fs.writeFileSync(configPath, config.replace(line, replacement));

// index.html CSP. The app gets no server headers, so the bundled copy
// carries its own policy: the one in the page, or NATIVE_CSP inserted.
const NATIVE_CSP = (origin) =>
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; " +
    `connect-src 'self' ${origin}; manifest-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'`;
const CSP_META = /<meta[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/i;
const indexPath = path.join(PUBLIC, "index.html");
if (!fs.existsSync(indexPath)) fail(`${indexPath} not found. Run \`npx cap sync ios\` first.`);
let cspNote;
{
    let html = fs.readFileSync(indexPath, "utf8");
    if (!CSP_META.test(html) && !html.includes("__NATIVE_API_ORIGIN__")) {
        // None yet: insert one in <head>, before its first stylesheet or
        // script (so it governs them), else just before </head>.
        const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
        if (!head) fail("index.html has no <head>…</head> to put the Content-Security-Policy in.");
        const headStart = head.index + head[0].indexOf(">") + 1;
        const inner = head[1];
        const first = inner.search(/<link\b[^>]*rel=["']?stylesheet|<script\b/i);
        const at = headStart + (first >= 0 ? first : inner.length);
        const indent = (html.slice(0, at).match(/[ \t]*$/) || [""])[0];
        const tag = `<meta http-equiv="Content-Security-Policy" content="${NATIVE_CSP(apiBase)}">`;
        html = html.slice(0, at) + tag + "\n" + (first >= 0 ? indent : "") + html.slice(at);
        cspNote = "CSP meta inserted";
    } else if (html.includes("__NATIVE_API_ORIGIN__")) {
        html = html.split("__NATIVE_API_ORIGIN__").join(apiBase);
        cspNote = "CSP placeholder filled";
    } else {
        // <meta http-equiv="Content-Security-Policy" content="…">: add the
        // origin to its connect-src directive (once).
        const meta = /(<meta[^>]*http-equiv=["']Content-Security-Policy["'][^>]*content=")([^"]*)(")/i;
        const m = html.match(meta);
        if (!m) fail('index.html\'s CSP meta must be written as http-equiv="…" before content="…" (double quotes).');
        const parts = m[2].split(";").map((d) => d.trim()).filter(Boolean);
        const i = parts.findIndex((d) => /^connect-src\b/i.test(d));
        if (i < 0) fail("index.html's CSP has no connect-src, so the app couldn't call the API. Add one (with __NATIVE_API_ORIGIN__).");
        if (!parts[i].split(/\s+/).includes(apiBase)) parts[i] += " " + apiBase;
        html = html.replace(meta, (all, open, _old, close) => open + parts.join("; ") + close);
        cspNote = "API origin in CSP connect-src";
    }
    fs.writeFileSync(indexPath, html);
}

console.log(`set-api-base: ${replacement} (${cspNote})`);
