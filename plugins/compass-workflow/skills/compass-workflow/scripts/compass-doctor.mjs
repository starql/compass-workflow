#!/usr/bin/env node
// Check whether a target repository has a healthy Compass setup.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { lintBaselines } from "./compass-baseline-lint.mjs";

const args = process.argv.slice(2);

function usage() {
  console.error(`Usage: node compass-doctor.mjs [--root <path>] [--json]

Checks Compass directories, templates, copied scripts, baseline metadata, and retired project hooks.`);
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

function relExists(path) {
  return existsSync(join(root, path));
}

function requirePath(path) {
  if (!relExists(path)) errors.push(`missing ${path}`);
}

function warnPath(path, message) {
  if (relExists(path)) warnings.push(message || `unexpected ${path}`);
}

const hasV2 = relExists("docs/compass");
const hasLegacy = relExists("docs/能力基线");

let layout = null;
if (hasV2) {
  layout = {
    name: "v2",
    indexPath: "docs/compass/index.md",
    workflowPath: "docs/compass/workflow.md",
    baselineDir: "docs/compass/baselines",
    cutDir: "docs/compass/cuts",
    archiveDir: "docs/compass/cuts/archive",
    surveyDir: "docs/compass/surveys",
    auditDir: "docs/compass/audits",
    scriptDir: "scripts/compass",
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
    scriptDir: ".claude/scripts",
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
    `${layout.baselineDir}/_template.md`,
    `${layout.cutDir}/_template.md`,
    `${layout.scriptDir}/baseline-freshness.mjs`,
    `${layout.scriptDir}/baseline-drift-check.mjs`,
    `${layout.scriptDir}/compass-index.mjs`,
    `${layout.scriptDir}/compass-doctor.mjs`,
    `${layout.scriptDir}/compass-new-cut.mjs`,
    `${layout.scriptDir}/compass-new-baseline.mjs`,
    `${layout.scriptDir}/compass-survey-stats.mjs`,
    `${layout.scriptDir}/compass-baseline-lint.mjs`,
    `${layout.scriptDir}/compass-migrate-legacy.mjs`,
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
