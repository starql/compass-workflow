#!/usr/bin/env node
// Release script for compass-workflow.
// Usage:
//   node scripts/release.mjs --patch [--dry-run]
//   node scripts/release.mjs --minor [--dry-run]
//   node scripts/release.mjs --major [--dry-run]
//   node scripts/release.mjs <explicit-version> [--dry-run]
//   pnpm release                          (= --patch)
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dryRun = process.argv.includes("--dry-run");

function bumpVersion(current, level) {
  const [major, minor, patch] = current.split(".").map(Number);
  if (level === "major") return `${major + 1}.0.0`;
  if (level === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

const explicitVersion = process.argv.find((a) => /^\d+\.\d+\.\d+$/.test(a));
const level = process.argv.includes("--major") ? "major"
  : process.argv.includes("--minor") ? "minor"
  : process.argv.includes("--patch") ? "patch"
  : null;

// package.json is the single source of truth
const pkgPath = join(repoRoot, "package.json");
const currentVersion = JSON.parse(readFileSync(pkgPath, "utf8")).version;

const newVersion = explicitVersion || (level ? bumpVersion(currentVersion, level) : null);

if (!newVersion) {
  console.error("Usage: node scripts/release.mjs [--patch|--minor|--major|<version>] [--dry-run]");
  console.error(`Current: ${currentVersion}`);
  console.error("Examples:");
  console.error("  node scripts/release.mjs --patch");
  console.error("  node scripts/release.mjs --minor");
  console.error("  node scripts/release.mjs 1.0.0");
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

function run(cmd) {
  console.log(`  $ ${cmd}`);
  if (!dryRun) execSync(cmd, { cwd: repoRoot, stdio: "inherit" });
}

const label = level ? `${level} (${currentVersion} → ${newVersion})` : `${currentVersion} → ${newVersion}`;
console.log(`\nBumping ${label}${dryRun ? " (dry run)" : ""}\n`);

const initialStatus = execSync("git status --porcelain", { cwd: repoRoot, encoding: "utf8" }).trim();
if (initialStatus && !dryRun) {
  console.error("Working tree is not clean. Commit or stash changes before running release.");
  console.error(initialStatus);
  process.exit(1);
}

// 1. Update version source of truth and downstream files
const versionPattern = new RegExp(
  `"version":\\s*"${currentVersion.replace(/\./g, "\\.")}"`,
  "g",
);
const codexVersionPattern = new RegExp(
  `"version":\\s*"${currentVersion.replace(/\./g, "\\.")}(?:\\+codex\\.[a-z0-9-]+)?"`,
  "g",
);
replaceVersion("package.json", versionPattern, `"version": "${newVersion}"`);
replaceVersion("plugins/compass-workflow/.claude-plugin/plugin.json", versionPattern, `"version": "${newVersion}"`);
replaceVersion("plugins/compass-workflow/.codex-plugin/plugin.json", codexVersionPattern, `"version": "${newVersion}"`);
replaceVersion(".claude-plugin/marketplace.json", versionPattern, `"version": "${newVersion}"`);
replaceVersion(".agents/plugins/marketplace.json", versionPattern, `"version": "${newVersion}"`);

// 2. 更新分发运行时版本
const productVersionPattern = new RegExp(
  `PRODUCT_VERSION = "${currentVersion.replace(/\./g, "\\.")}"`,
);
replaceVersion(
  "plugins/compass-workflow/core/constants.mjs",
  productVersionPattern,
  `PRODUCT_VERSION = "${newVersion}"`,
);

// 3. Verify bundle before committing.
console.log("");
run("npm run check");

// 4. Git operations
console.log("");
const changed = execSync("git status --porcelain", { cwd: repoRoot, encoding: "utf8" }).trim();
if (!changed) {
  console.log("No changes to commit.");
} else {
  run(
    [
      "git add",
      "package.json",
      ".claude-plugin/marketplace.json",
      ".agents/plugins/marketplace.json",
      "plugins/compass-workflow/.claude-plugin/plugin.json",
      "plugins/compass-workflow/.codex-plugin/plugin.json",
      "plugins/compass-workflow",
    ].join(" "),
  );
  run(`git commit -m "chore: bump version to ${newVersion}"`);
  run(`git tag v${newVersion}`);
  const currentBranch = execSync("git rev-parse --abbrev-ref HEAD", { cwd: repoRoot, encoding: "utf8" }).trim();
  run(`git push origin ${currentBranch} --tags`);
  if (dryRun) {
    console.log(`\nDry run complete. Tag v${newVersion} would be created locally and pushed with ${currentBranch}.`);
  } else {
    console.log(`\nDone. Tag v${newVersion} created and pushed with ${currentBranch}.`);
  }
}
