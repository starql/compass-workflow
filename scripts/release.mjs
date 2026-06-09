#!/usr/bin/env node
// Release script for compass-workflow.
// Usage: node scripts/release.mjs <new-version> [--dry-run]
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, copyFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dryRun = process.argv.includes("--dry-run");
const newVersion = process.argv.find((a) => /^\d+\.\d+\.\d+$/.test(a));

if (!newVersion) {
  console.error("Usage: node scripts/release.mjs <new-version> [--dry-run]");
  console.error("Example: node scripts/release.mjs 0.3.0");
  process.exit(1);
}

function replaceVersion(filePath, pattern, replacement) {
  const abs = join(repoRoot, filePath);
  const content = readFileSync(abs, "utf8");
  const next = content.replace(pattern, replacement);
  if (next === content) {
    console.log(`  (unchanged) ${filePath}`);
    return false;
  }
  if (!dryRun) writeFileSync(abs, next);
  console.log(`  ${dryRun ? "[DRY RUN] " : ""}${filePath}`);
  return true;
}

function syncFile(src, dest) {
  const destAbs = join(repoRoot, dest);
  const srcAbs = join(repoRoot, src);
  if (!dryRun) copyFileSync(srcAbs, destAbs);
  console.log(`  ${dryRun ? "[DRY RUN] " : ""}sync: ${src} → ${dest}`);
}

function run(cmd) {
  console.log(`  $ ${cmd}`);
  if (!dryRun) execSync(cmd, { cwd: repoRoot, stdio: "inherit" });
}

const currentVersion = JSON.parse(
  readFileSync(join(repoRoot, "plugins/compass-workflow/.claude-plugin/plugin.json"), "utf8"),
).version;

console.log(`\nBumping ${currentVersion} → ${newVersion}${dryRun ? " (dry run)" : ""}\n`);

// 1. plugin.json files
const versionPattern = new RegExp(
  `"version":\\s*"${currentVersion.replace(/\./g, "\\.")}"`,
  "g",
);
replaceVersion("plugins/compass-workflow/.claude-plugin/plugin.json", versionPattern, `"version": "${newVersion}"`);
replaceVersion("plugins/compass-workflow/.codex-plugin/plugin.json", versionPattern, `"version": "${newVersion}"`);
replaceVersion(".claude-plugin/marketplace.json", versionPattern, `"version": "${newVersion}"`);

// 2. init-compass.mjs VERSION constant
const initVersionPattern = new RegExp(
  `const VERSION = "${currentVersion.replace(/\./g, "\\.")}"`,
);
replaceVersion("skills/compass-workflow/scripts/init-compass.mjs", initVersionPattern, `const VERSION = "${newVersion}"`);

// 3. Sync skills/ → plugins/
console.log("");
syncFile(
  "skills/compass-workflow/scripts/init-compass.mjs",
  "plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs",
);

// 4. Git operations
console.log("");
const changed = execSync("git status --porcelain", { cwd: repoRoot, encoding: "utf8" }).trim();
if (!changed) {
  console.log("No changes to commit.");
} else {
  run(`git add -A`);
  run(`git commit -m "chore: bump version to ${newVersion}"`);
  run(`git tag v${newVersion}`);
  console.log(`\nDone. Tag v${newVersion} created locally.`);
  console.log(`Push with: git push origin main --tags`);
}
