#!/usr/bin/env node
// Copy legacy Compass files into the v2 docs/compass layout.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const args = process.argv.slice(2);

function usage() {
  console.error(`Usage: node compass-migrate-legacy.mjs [--root <path>] [--force]

Copies docs/能力基线 and docs/superpowers/plans into docs/compass without deleting legacy files.`);
}

function readArg(name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  return args[index + 1] || null;
}

function hasFlag(name) {
  return args.includes(name);
}

if (hasFlag("--help") || hasFlag("-h")) {
  usage();
  process.exit(0);
}

const root = resolve(readArg("--root") || process.cwd());
const force = hasFlag("--force");
const created = [];

function ensureDir(path) {
  if (!existsSync(path)) {
    mkdirSync(path, { recursive: true });
    created.push(path);
  }
}

function copyIfAllowed(src, dest) {
  if (!existsSync(src)) return;
  ensureDir(dirname(dest));
  if (existsSync(dest) && !force) return;
  copyFileSync(src, dest);
  created.push(dest);
}

function writeIfAllowed(dest, content) {
  ensureDir(dirname(dest));
  if (existsSync(dest) && !force) return;
  writeFileSync(dest, content);
  created.push(dest);
}

const legacyBaselineDir = join(root, "docs/能力基线");
const legacyPlanDir = join(root, "docs/superpowers/plans");
if (!existsSync(legacyBaselineDir) && !existsSync(legacyPlanDir)) {
  console.error("No legacy Compass layout found.");
  process.exit(1);
}

for (const dir of [
  "docs/compass/baselines",
  "docs/compass/cuts/archive",
  "docs/compass/surveys",
  "docs/compass/audits",
]) {
  ensureDir(join(root, dir));
}

if (existsSync(legacyBaselineDir)) {
  for (const file of readdirSync(legacyBaselineDir).filter((name) => name.endsWith(".md"))) {
    const src = join(legacyBaselineDir, file);
    if (file.startsWith("_")) continue;
    if (/survey|选靶|探查/i.test(file)) {
      copyIfAllowed(src, join(root, "docs/compass/surveys", file));
    } else if (/audit|审计/i.test(file)) {
      copyIfAllowed(src, join(root, "docs/compass/audits", file));
    } else {
      copyIfAllowed(src, join(root, "docs/compass/baselines", file));
    }
  }
}

if (existsSync(legacyPlanDir)) {
  for (const file of readdirSync(legacyPlanDir).filter((name) => name.endsWith(".md"))) {
    copyIfAllowed(join(legacyPlanDir, file), join(root, "docs/compass/cuts", file));
  }
  const archiveDir = join(legacyPlanDir, "archive");
  if (existsSync(archiveDir)) {
    for (const file of readdirSync(archiveDir).filter((name) => name.endsWith(".md"))) {
      copyIfAllowed(join(archiveDir, file), join(root, "docs/compass/cuts/archive", file));
    }
  }
}

const workflow = `# Compass Workflow

This repository was migrated from the legacy Compass layout.

- Current truth: \`docs/compass/baselines/\`
- Active cuts: \`docs/compass/cuts/\`
- Archived cuts: \`docs/compass/cuts/archive/\`
- Surveys: \`docs/compass/surveys/\`
- Audits: \`docs/compass/audits/\`
`;

const index = `# Compass Index

> Migrated from legacy Compass layout.
> 罗盘脚本由 compass-workflow 插件提供，通过罗盘 skill 触发对应命令。
`;

writeIfAllowed(join(root, "docs/compass/workflow.md"), workflow);
writeIfAllowed(join(root, "docs/compass/index.md"), index);

console.log("Migrated legacy Compass layout to docs/compass.");
console.log("Legacy files were copied, not deleted.");
if (created.length) {
  console.log("Created/updated:");
  for (const path of created) console.log(`  - ${path.replace(`${root}/`, "")}`);
}
