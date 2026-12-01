"use strict";

// Syntax-checks every JavaScript file the apps ship, so new files are covered without editing package.json.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const roots = ["background.cjs", "vod.cjs", "lib", "dist", "tools", "win/main", "win/renderer", "win/tools", "win/dev", "win/preload.js"];
const skip = new Set(["node_modules", "dist-electron"]);

function collect(entry, out) {
  const full = path.join(root, entry);
  if (!fs.existsSync(full)) return;
  const stat = fs.statSync(full);
  if (stat.isFile()) {
    if (/\.(c|m)?js$/.test(full)) out.push(full);
    return;
  }
  for (const name of fs.readdirSync(full)) {
    if (!skip.has(name)) collect(path.join(entry, name), out);
  }
}

const files = [];
for (const entry of roots) collect(entry, files);

let failed = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) {
    failed += 1;
    console.error(`${path.relative(root, file)}\n${result.stderr}`);
  }
}
console.log(`Checked ${files.length} files, ${failed} failed.`);
process.exit(failed ? 1 : 0);
