#!/usr/bin/env node
// Check whether a target repository has a healthy Compass setup.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { lintBaselines } from "./compass-baseline-lint.mjs";

const args = process.argv.slice(2);

function usage() {
  console.error(`Usage: node compass-doctor.mjs [--root <path>] [--json]

Read-only health check. It reports Compass directories, templates, baseline metadata,
retired project hooks, and stale sync rules. It does not modify project files.`);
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
const json = hasFlag("--json");
const errors = [];
const warnings = [];
const staleSyncPolicyPatterns = [
  /改动落地后，必须\s*`?\/同步/,
  /每次改动落地后，必须/,
  /模块改动后，跑\s*`?\/同步/,
  /实施后同步基线/,
];

function relExists(path) {
  return existsSync(join(root, path));
}

function requirePath(path) {
  if (!relExists(path)) errors.push(`missing ${path}`);
}

function warnPath(path, message) {
  if (relExists(path)) warnings.push(message || `unexpected ${path}`);
}

function warnStaleSyncPolicy(path) {
  if (!relExists(path)) return;
  let content = "";
  try {
    content = readFileSync(join(root, path), "utf8");
  } catch {
    return;
  }
  if (staleSyncPolicyPatterns.some((pattern) => pattern.test(content))) {
    warnings.push(`stale sync policy in ${path}: doctor is read-only; run compass-upgrade.mjs to refresh project guidance so only changes that alter baseline assertions require sync`);
  }
}

const hasV2 = relExists("docs/compass");
const hasLegacy = relExists("docs/能力基线");

let layout = null;
if (hasV2) {
  layout = {
    name: "v2",
    indexPath: "docs/compass/index.md",
    workflowPath: "docs/compass/工作流.md",
    baselineDir: "docs/compass/baselines",
    cutDir: "docs/compass/cuts",
    archiveDir: "docs/compass/cuts/archive",
    surveyDir: "docs/compass/surveys",
    auditDir: "docs/compass/audits",
  };
} else if (hasLegacy) {
  layout = {
    name: "legacy",
    indexPath: "docs/能力基线/_index.md",
    workflowPath: "docs/engineering/能力基线工作流.md",
    baselineDir: "docs/能力基线",
    cutDir: "docs/superpowers/plans",
    archiveDir: "docs/superpowers/plans/archive",
    surveyDir: "docs/能力基线",
    auditDir: "docs/能力基线",
  };
} else {
  errors.push("missing Compass layout: expected docs/compass/ or docs/能力基线/");
}

if (layout) {
  [
    layout.indexPath,
    layout.workflowPath,
    layout.baselineDir,
    layout.cutDir,
    layout.archiveDir,
    layout.surveyDir,
    layout.auditDir,
    `${layout.baselineDir}/_模板.md`,
    `${layout.cutDir}/_模板.md`,
  ].forEach(requirePath);

  const baselineDir = join(root, layout.baselineDir);
  if (existsSync(baselineDir)) {
    for (const file of readdirSync(baselineDir).filter((name) => name.endsWith(".md") && !name.startsWith("_"))) {
      const relative = `${layout.baselineDir}/${file}`;
      const content = readFileSync(join(root, relative), "utf8");
      for (const meta of ["baseline-paths", "verified-at", "code-anchor"]) {
        if (!content.includes(`${meta}:`)) warnings.push(`${relative} missing ${meta}`);
      }
    }
  }

  const baselineQuality = lintBaselines(root);
  for (const issue of baselineQuality.errors) {
    errors.push(`baseline quality: ${issue.file}: ${issue.message}`);
  }
  for (const issue of baselineQuality.warnings) {
    warnings.push(`baseline quality: ${issue.file}: ${issue.message}`);
  }
  for (const issue of baselineQuality.infos) {
    warnings.push(`baseline quality: ${issue.file}: ${issue.message}`);
  }

  [
    "AGENTS.md",
    "CLAUDE.md",
    layout.workflowPath,
    `${layout.baselineDir}/_模板.md`,
    `${layout.cutDir}/_模板.md`,
  ].forEach(warnStaleSyncPolicy);
}

if (!relExists("AGENTS.md")) warnings.push("missing AGENTS.md compass guidance");
warnPath(".claude/hooks/baseline-guard.mjs", "retired project-level baseline guard still exists");

if (relExists(".claude/settings.json")) {
  try {
    const settings = readFileSync(join(root, ".claude/settings.json"), "utf8");
    if (settings.includes("baseline-guard.mjs")) {
      warnings.push("retired baseline-guard.mjs hook still referenced in .claude/settings.json");
    }
  } catch {
    warnings.push("could not read .claude/settings.json");
  }
}

const result = {
  root,
  layout: layout?.name || "missing",
  status: errors.length ? "error" : warnings.length ? "warning" : "healthy",
  errors,
  warnings,
};

if (json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`Compass doctor: ${result.status}`);
  console.log(`Root: ${root}`);
  console.log(`Layout: ${result.layout}`);
  for (const error of errors) console.log(`ERROR ${error}`);
  for (const warning of warnings) console.log(`WARN ${warning}`);
}

process.exit(errors.length ? 1 : 0);
