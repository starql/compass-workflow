#!/usr/bin/env node
// Generate a human-facing Compass index.
// Supports v2 layout (docs/compass) and legacy layout (docs/能力基线 + docs/superpowers/plans).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { dirname, join } from "node:path";

const cwd = process.cwd();
const explicitWrite = process.argv.includes("--write");

const hasV2 = existsSync(join(cwd, "docs/compass"));
const layout = hasV2
  ? {
      name: "v2",
      root: "docs/compass",
      indexPath: "docs/compass/index.md",
      baselineDir: "docs/compass/baselines",
      cutDir: "docs/compass/cuts",
      cutArchiveDir: "docs/compass/cuts/archive",
      surveyDir: "docs/compass/surveys",
      auditDir: "docs/compass/audits",
      scriptDir: "scripts/compass",
    }
  : {
      name: "legacy",
      root: "docs",
      indexPath: "docs/能力基线/_index.md",
      baselineDir: "docs/能力基线",
      cutDir: "docs/superpowers/plans",
      cutArchiveDir: "docs/superpowers/plans/archive",
      surveyDir: "docs/能力基线",
      auditDir: "docs/能力基线",
      scriptDir: ".claude/scripts",
    };

function listMarkdown(dir, { includeTemplates = false } = {}) {
  try {
    return readdirSync(join(cwd, dir))
      .filter((f) => f.endsWith(".md"))
      .filter((f) => includeTemplates || !f.startsWith("_"))
      .sort();
  } catch {
    return [];
  }
}

function readMeta(content, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = content.match(new RegExp(`${escaped}:\\s*([^\\n>]+?)(?:\\s*-->)?$`, "m"));
  return m?.[1]?.trim();
}

function parseBaseline(file) {
  const path = join(layout.baselineDir, file);
  const content = readFileSync(join(cwd, path), "utf8");
  const vm = content.match(
    /(?:最后核对|Last verified)[:：]\s*([0-9]{4}-[0-9]{2}-[0-9]{2})(?:[^@\n]*@\s*(?:commit\s*)?`?([0-9a-f]{7,40})`?)?/,
  );
  const pathsRaw = readMeta(content, "baseline-paths") || "";
  const paths = pathsRaw.split(",").map((s) => s.trim()).filter((s) => s && !s.startsWith("<"));
  const metaHash = readMeta(content, "code-anchor");
  const hash = metaHash && metaHash !== "none" && !metaHash.startsWith("<") ? metaHash : vm?.[2];
  return {
    module: file.replace(/\.md$/, ""),
    file,
    path,
    verifiedAt: readMeta(content, "verified-at") || vm?.[1] || "",
    codeAnchor: hash || "",
    paths,
  };
}

function shell(cmd) {
  return execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

function quotePath(path) {
  return `'${path.replace(/'/g, "'\\''")}'`;
}

function driftFor(baseline, changed) {
  if (!baseline.paths.length) return { label: "no paths", commits: 0, uncommitted: 0 };
  const quoted = baseline.paths.map(quotePath).join(" ");
  let commits = 0;
  try {
    let cmd = null;
    if (baseline.codeAnchor) cmd = `git -c core.quotepath=false log ${baseline.codeAnchor}..HEAD --oneline -- ${quoted}`;
    else if (baseline.verifiedAt) cmd = `git -c core.quotepath=false log --since=${baseline.verifiedAt} --oneline -- ${quoted}`;
    if (cmd) {
      const out = shell(cmd);
      commits = out ? out.split("\n").length : 0;
    }
  } catch {
    return { label: "check failed", commits: 0, uncommitted: 0 };
  }
  const uncommitted = changed.filter((f) => baseline.paths.some((p) => f.startsWith(p))).length;
  if (commits || uncommitted) return { label: `drift ${commits}c/${uncommitted}w`, commits, uncommitted };
  return { label: "fresh", commits, uncommitted };
}

function planProgress(file) {
  const content = readFileSync(join(cwd, layout.cutDir, file), "utf8");
  const module = content.match(/baseline-module:\s*([^>]+?)\s*-->/)?.[1]?.trim() || "";
  const current = content.match(/当前进度[:：]\s*(.+)/)?.[1]?.trim() || "";
  const next = content.match(/下一步[:：]\s*(.+)/)?.[1]?.trim() || "";
  return { file, module, current, next };
}

function indexLink(path) {
  const prefix = `${layout.root}/`;
  if (path.startsWith(prefix)) return path.slice(prefix.length);
  return path;
}

let changed = [];
try {
  changed = shell("git -c core.quotepath=false status --porcelain -uall")
    .split("\n")
    .map((l) => l.slice(3).trim())
    .filter(Boolean)
    .flatMap((p) => (p.includes(" -> ") ? p.split(" -> ") : [p]));
} catch {
  // ignore
}

const baselines = listMarkdown(layout.baselineDir).map(parseBaseline);
const activeCuts = listMarkdown(layout.cutDir).filter((f) => f !== "index.md").map(planProgress);
const archivedCuts = listMarkdown(layout.cutArchiveDir);
const surveys = listMarkdown(layout.surveyDir).filter((f) => f.includes("survey") || f.includes("选靶"));
const audits = listMarkdown(layout.auditDir).filter((f) => f.includes("audit") || f.includes("审计"));

const baselineRows = baselines.length
  ? baselines
      .map((b) => {
        const drift = driftFor(b, changed);
        return `| ${b.module} | [${b.file}](${indexLink(b.path)}) | ${b.verifiedAt || "-"} | ${b.codeAnchor || "-"} | ${drift.label} |`;
      })
      .join("\n")
  : "| - | - | - | - | - |";

const cutRows = activeCuts.length
  ? activeCuts
      .map((p) => `| ${p.module || "-"} | [${p.file}](${indexLink(join(layout.cutDir, p.file))}) | ${p.current || "-"} | ${p.next || "-"} |`)
      .join("\n")
  : "| - | - | - | - |";

const now = new Date().toISOString().slice(0, 10);
const content = `# Compass Index

> Generated: ${now}
> Layout: ${layout.name}

## How To Read This

- \`baselines/\` are current implementation state and should stay valid.
- \`cuts/\` are active slice plans.
- \`cuts/archive/\`, \`surveys/\`, and \`audits/\` are dated snapshots and may naturally become stale.
- Drift column format: \`fresh\`, \`drift <commits>c/<worktree-files>w\`, \`no paths\`, or \`check failed\`.

## Current Truth

| Module | Baseline | Verified | Code Anchor | Drift |
|---|---|---:|---|---|
${baselineRows}

## Active Slices

| Module | Slice | Current | Next |
|---|---|---|---|
${cutRows}

## Snapshots

- Surveys: ${surveys.length} file(s) in \`${layout.surveyDir}/\`
- Audits: ${audits.length} file(s) in \`${layout.auditDir}/\`
- Archived slices: ${archivedCuts.length} file(s) in \`${layout.cutArchiveDir}/\`

## Commands

\`\`\`bash
node ${layout.scriptDir}/compass-index.mjs --write
node ${layout.scriptDir}/baseline-drift-check.mjs
node ${layout.scriptDir}/baseline-freshness.mjs <module>
node ${layout.scriptDir}/compass-doctor.mjs
node ${layout.scriptDir}/compass-baseline-lint.mjs
node ${layout.scriptDir}/compass-new-baseline.mjs --module <module> --paths <path>
node ${layout.scriptDir}/compass-new-cut.mjs --module <module> --topic <topic>
node ${layout.scriptDir}/compass-survey-stats.mjs
\`\`\`
`;

if (explicitWrite) {
  mkdirSync(dirname(join(cwd, layout.indexPath)), { recursive: true });
  writeFileSync(join(cwd, layout.indexPath), content);
  console.log(`Wrote ${layout.indexPath}`);
} else {
  process.stdout.write(content);
}
