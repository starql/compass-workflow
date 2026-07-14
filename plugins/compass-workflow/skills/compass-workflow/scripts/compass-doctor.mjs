#!/usr/bin/env node
// Check whether a target repository has a healthy Compass setup.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { lintBaselines } from "./compass-baseline-lint.mjs";

const args = process.argv.slice(2);

function usage() {
  console.error(`Usage: node compass-doctor.mjs [--root <path>] [--json]

Read-only health check. It reports Compass directories, templates, baseline metadata,
legacy v2 entry aliases, retired project hooks, and stale sync rules. It does not modify project files.`);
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
  /改动落地后，必须\s*`?\/(?:同步|sync)/i,
  /本模块每次改动落地后，必须/,
  /每次改动落地后，必须/,
  /模块改动后，跑\s*`?\/(?:同步|sync)/i,
  /实施后同步基线/,
];

function relExists(path) {
  return existsSync(join(root, path));
}

function requirePath(path) {
  if (!relExists(path)) errors.push(`missing ${path}`);
}

function requireAnyPath(canonical, legacyPaths = []) {
  const candidates = [canonical, ...legacyPaths];
  if (!candidates.some(relExists)) {
    errors.push(`missing ${canonical}`);
  }
}

function warnPath(path, message) {
  if (relExists(path)) warnings.push(message || `unexpected ${path}`);
}

function warnLegacyPath(legacyPath, canonicalPath) {
  if (!relExists(legacyPath)) return;
  warnings.push(`legacy Compass v2 entry ${legacyPath}: ${canonicalPath} is the canonical path; run compass-upgrade.mjs to replace old entries with compatibility pointers`);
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

function warnMissingAgentWorkflowBlock() {
  if (!relExists("AGENTS.md")) return;
  let content = "";
  try {
    content = readFileSync(join(root, "AGENTS.md"), "utf8");
  } catch {
    return;
  }
  if (!content.includes("<!-- compass-agent-workflow:start -->") || !content.includes("<!-- compass-agent-workflow:end -->")) {
    warnings.push("missing compass-agent-workflow block in AGENTS.md: doctor is read-only; run compass-upgrade.mjs to add the standard agent collaboration workflow while preserving project-specific rules");
  }
}

function warnMissingProjectRulesSkeleton() {
  if (!relExists("AGENTS.md")) return;
  let content = "";
  try {
    content = readFileSync(join(root, "AGENTS.md"), "utf8");
  } catch {
    return;
  }
  const required = [
    "## 项目规则",
    "### 项目概览",
    "### 常用命令",
    "### 验证策略",
    "### 外部服务与密钥",
    "### 模块与基线映射",
    "### 业务术语",
    "### 禁止事项",
    "### 提交与工作区",
  ];
  if (!required.every((phrase) => content.includes(phrase))) {
    warnings.push("missing project rules skeleton in AGENTS.md: doctor is read-only; run compass-upgrade.mjs to add a fill-in project facts section without overwriting existing project-specific rules");
  }
}

const hasV2 = relExists("docs/compass");
const hasLegacy = relExists("docs/能力基线");

let layout = null;
if (hasV2) {
  layout = {
    name: "v2",
    indexPath: "docs/compass/首页.md",
    indexAliases: ["docs/compass/index.md"],
    workflowPath: "docs/compass/工作流.md",
    workflowAliases: ["docs/compass/workflow.md"],
    baselineDir: "docs/compass/baselines",
    cutDir: "docs/compass/cuts",
    archiveDir: "docs/compass/cuts/archive",
    surveyDir: "docs/compass/surveys",
    auditDir: "docs/compass/audits",
    baselineTemplate: "docs/compass/baselines/_模板.md",
    baselineTemplateAliases: ["docs/compass/baselines/_template.md"],
    cutTemplate: "docs/compass/cuts/_模板.md",
    cutTemplateAliases: ["docs/compass/cuts/_template.md"],
    goalsTemplate: "docs/compass/goals/_模板.md",
    goalsTemplateAliases: [],
  };
  layout.goalsDir = "docs/compass/goals";
  layout.goalsArchiveDir = "docs/compass/goals/archive";
} else if (hasLegacy) {
  layout = {
    name: "legacy",
    indexPath: "docs/能力基线/_index.md",
    indexAliases: [],
    workflowPath: "docs/engineering/能力基线工作流.md",
    workflowAliases: [],
    baselineDir: "docs/能力基线",
    cutDir: "docs/superpowers/plans",
    archiveDir: "docs/superpowers/plans/archive",
    surveyDir: "docs/能力基线",
    auditDir: "docs/能力基线",
    baselineTemplate: "docs/能力基线/_模板.md",
    baselineTemplateAliases: [],
    cutTemplate: "docs/superpowers/plans/_模板.md",
    cutTemplateAliases: [],
  };
} else {
  errors.push("missing Compass layout: expected docs/compass/ or docs/能力基线/");
}

if (layout) {
  const requiredDirs = [
    layout.baselineDir,
    layout.cutDir,
    layout.archiveDir,
    layout.surveyDir,
    layout.auditDir,
  ];
  if (layout.goalsDir) {
    requiredDirs.push(layout.goalsDir, layout.goalsArchiveDir);
  }
  requiredDirs.forEach(requirePath);
  requireAnyPath(layout.indexPath, layout.indexAliases);
  requireAnyPath(layout.workflowPath, layout.workflowAliases);
  requireAnyPath(layout.baselineTemplate, layout.baselineTemplateAliases);
  requireAnyPath(layout.cutTemplate, layout.cutTemplateAliases);
  if (layout.goalsTemplate) {
    requireAnyPath(layout.goalsTemplate, layout.goalsTemplateAliases);
  }

  for (const alias of layout.indexAliases) warnLegacyPath(alias, layout.indexPath);
  for (const alias of layout.workflowAliases) warnLegacyPath(alias, layout.workflowPath);
  for (const alias of layout.baselineTemplateAliases) warnLegacyPath(alias, layout.baselineTemplate);
  for (const alias of layout.cutTemplateAliases) warnLegacyPath(alias, layout.cutTemplate);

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

  if (layout.goalsDir) {
    const goalsDir = join(root, layout.goalsDir);
    if (existsSync(goalsDir)) {
      for (const file of readdirSync(goalsDir).filter((name) => name.endsWith(".md") && !name.startsWith("_"))) {
        const relative = `${layout.goalsDir}/${file}`;
        const content = readFileSync(join(root, relative), "utf8");
        for (const meta of ["goal-id", "based-on-baseline", "status"]) {
          if (!content.includes(`${meta}:`)) warnings.push(`${relative} missing ${meta}`);
        }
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
    layout.indexPath,
    ...layout.indexAliases,
    layout.workflowPath,
    ...layout.workflowAliases,
    layout.baselineTemplate,
    ...layout.baselineTemplateAliases,
    layout.cutTemplate,
    ...layout.cutTemplateAliases,
  ].forEach(warnStaleSyncPolicy);
}

if (!relExists("AGENTS.md")) warnings.push("missing AGENTS.md compass guidance");
warnMissingAgentWorkflowBlock();
warnMissingProjectRulesSkeleton();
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
