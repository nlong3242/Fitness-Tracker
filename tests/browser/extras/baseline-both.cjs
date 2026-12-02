/* Takes the baseline on two trees, one after the other (both use port
   8091), on the same day, and compares them:
       node extras/baseline-both.cjs <before-tree>
   <before-tree>: a checkout of the code to compare against, e.g.
       git worktree add --detach <folder> refactor-start
   (copy tests/browser/node_modules into it once). The "after" tree is this
   one. Both use THIS copy of baseline.test.cjs, so the two runs do the
   same things. Results: "test screenshots/refactor-baseline/before|after". */
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const beforeTree = process.argv[2];
if (!beforeTree) { console.error("usage: node extras/baseline-both.cjs <before-tree>"); process.exit(2); }
const OUT = path.resolve(__dirname, "../../../test screenshots/refactor-baseline");
const script = fs.readFileSync(path.join(__dirname, "baseline.test.cjs"));

for (const [label, tree] of [["before", path.resolve(beforeTree)], ["after", path.resolve(__dirname, "../../..")]]) {
    const dir = path.join(tree, "tests/browser");
    const out = path.join(OUT, label);
    fs.rmSync(out, { recursive: true, force: true });
    const copy = path.join(dir, "zz-baseline.test.cjs");
    fs.writeFileSync(copy, script);
    console.log(`\n== ${label}: ${tree}`);
    try {
        const r = spawnSync("npm test -- zz-baseline", { cwd: dir, stdio: "inherit", shell: true,
            env: { ...process.env, BASELINE_OUT: out } });
        if (r.status !== 0) { console.error(`${label}: the baseline run failed.`); process.exit(1); }
    } finally { fs.rmSync(copy, { force: true }); }
}
const r = spawnSync(process.execPath, [path.join(__dirname, "baseline-compare.cjs"), path.join(OUT, "before"), path.join(OUT, "after")],
    { stdio: "inherit" });
process.exit(r.status);
