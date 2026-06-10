#!/usr/bin/env node
// Import an external plan into the Compass cuts directory.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const args = process.argv.slice(2);

function readArg(name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  return args[index + 1] || null;
}

function hasFlag(name) {
  return args.includes(name);
}

if (hasFlag("--help") || hasFlag("-h")) {
  console.error(`Usage: node compass-import-plan.mjs --source <path> --module <name> [--root <path>] [--date YYYY-MM-DD] [--force]

Copies an external plan into docs/compass/cuts/ and inserts a baseline-module marker.
The original file is not modified.`);
  process.exit(0);
}

const root = resolve(readArg("--root") || process.cwd());
const source = readArg("--source");
const moduleName = readArg("--module") || readArg("-m");
const date = readArg("--date") || new Date().toISOString().slice(0, 10);
const force = hasFlag("--force");

if (!source) {
  console.error("Missing --source <path>");
  process.exit(1);
}

if (!moduleName) {
  console.error("Missing --module <name>");
  process.exit(1);
}

if (!existsSync(source)) {
  console.error(`Source not found: ${source}`);
  process.exit(1);
}

if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error(`Invalid --date: ${date}`);
  process.exit(1);
}

const hasV2 = existsSync(join(root, "docs/compass"));
const hasLegacy = existsSync(join(root, "docs/能力基线"));
const cutDir = hasV2 || !hasLegacy ? "docs/compass/cuts" : "docs/superpowers/plans";

function slug(value) {
  return value
    .trim()
    .replace(/[\\/:*?"<>|#%{}^~[\]`]+/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    || "untitled";
}

const srcName = basename(source, ".md");
const fileName = `${date}-${slug(moduleName)}-${slug(srcName)}.md`;
const targetPath = join(root, cutDir, fileName);
const relativePath = join(cutDir, fileName);

if (existsSync(targetPath) && !force) {
  console.error(`Target already exists: ${relativePath}`);
  console.error("Re-run with --force to overwrite.");
  process.exit(1);
}

let content;
try {
  content = readFileSync(source, "utf8");
} catch (e) {
  console.error(`Cannot read source: ${e.message}`);
  process.exit(1);
}

const marker = `<!-- baseline-module: ${moduleName} -->\n<!-- imported-from: ${source} -->\n<!-- imported-at: ${date} -->\n\n`;
const updated = marker + content.trimStart();

mkdirSync(join(root, cutDir), { recursive: true });
writeFileSync(targetPath, updated);
console.log(`Imported ${basename(source)} → ${relativePath}`);
