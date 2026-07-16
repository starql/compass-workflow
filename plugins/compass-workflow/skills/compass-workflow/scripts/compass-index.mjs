#!/usr/bin/env node
// Generate a human-facing Compass index.
// Supports v2 layout (docs/compass) and legacy layout (docs/能力基线 + docs/superpowers/plans).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";

function readArg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  return process.argv[index + 1] || null;
}

const cwd = resolve(readArg("--root") || process.cwd());
const explicitWrite = process.argv.includes("--write");
const summaryMode = process.argv.includes("--summary");

const hasV2 = existsSync(join(cwd, "docs/compass"));
const layout = hasV2
  ? {
      name: "v2",
      root: "docs/compass",
      indexPath: "docs/compass/首页.md",
      baselineDir: "docs/compass/baselines",
      cutDir: "docs/compass/cuts",
      cutArchiveDir: "docs/compass/cuts/archive",
      goalsDir: "docs/compass/goals",
      goalsArchiveDir: "docs/compass/goals/archive",
      surveyDir: "docs/compass/surveys",
      auditDir: "docs/compass/audits",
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

function parseGoal(file) {
  if (!layout.goalsDir) return null;
  const path = join(layout.goalsDir, file);
  let content = "";
  try {
    content = readFileSync(join(cwd, path), "utf8");
  } catch {
    return null;
  }
  const isActive = !content.includes("<!-- status: archived -->") && !content.includes("<!-- status: completed -->");
  const goalId = (content.match(/goal-id:\s*([^>]+?)\s*-->/)?.[1] || "").trim();
  const baselineId = (content.match(/based-on-baseline:\s*([^>]+?)\s*-->/)?.[1] || "").trim();
  // Count linked cuts by scanning cuts/ for goal-id markers
  let cutCount = 0;
  let completedCuts = 0;
  try {
    const cutFiles = readdirSync(join(cwd, layout.cutDir)).filter((f) => f.endsWith(".md") && !f.startsWith("_"));
    for (const cf of cutFiles) {
      let cc = "";
      try { cc = readFileSync(join(cwd, layout.cutDir, cf), "utf8"); } catch { continue; }
      const gid = (cc.match(/goal-id:\s*([^>]+?)\s*-->/)?.[1] || "").trim();
      if (gid === goalId) {
        cutCount++;
        if (cc.includes("<!-- status: completed -->") || cc.includes("<!-- status: archived -->")) completedCuts++;
      }
    }
  } catch { /* no cuts dir */ }
  return { file, goalId, baselineId, cutCount, completedCuts, isActive };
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
const baselinesWithDrift = baselines.map((b) => ({ ...b, drift: driftFor(b, changed) }));
const activeCuts = listMarkdown(layout.cutDir).filter((f) => f !== "首页.md" && !f.endsWith("-review.md") && !f.endsWith("-impl-review.md")).map(planProgress);
const archivedCuts = listMarkdown(layout.cutArchiveDir);
const goals = layout.goalsDir ? listMarkdown(layout.goalsDir).map(parseGoal).filter(Boolean) : [];
const activeGoals = goals.filter((g) => g.isActive);
const archivedGoals = goals.filter((g) => !g.isActive);
const surveys = listMarkdown(layout.surveyDir).filter((f) => f.includes("survey") || f.includes("选靶"));
const audits = listMarkdown(layout.auditDir).filter((f) => f.includes("audit") || f.includes("审计"));

const now = new Date().toISOString().slice(0, 10);

if (summaryMode) {
  // --summary: only output actionable items (drifted baselines, active cuts, active goals)
  const drifted = baselinesWithDrift.filter((b) => b.drift.label !== "fresh");
  const lines = [];
  if (drifted.length) {
    lines.push("## Drifted Baselines");
    for (const b of drifted) {
      lines.push(`- ${b.module}: ${b.drift.label} (verified ${b.verifiedAt || "?"})`);
    }
  }
  if (activeGoals.length) {
    lines.push("## Active Goals");
    for (const g of activeGoals) {
      lines.push(`- ${g.goalId}: ${g.completedCuts}/${g.cutCount} cuts done (baseline: ${g.baselineId})`);
    }
  }
  if (activeCuts.length) {
    lines.push("## Active Cuts");
    for (const p of activeCuts) {
      lines.push(`- [${p.module}] ${p.file}: ${p.current || "待开始"} → ${p.next || "待定"}`);
    }
  }
  if (!drifted.length && !activeGoals.length && !activeCuts.length) {
    // 全部 fresh，不输出内容
  }
  process.stdout.write(lines.join("\n") + "\n");
} else {
  const baselineRows = baselinesWithDrift.length
    ? baselinesWithDrift
        .map((b) => {
          return `| ${b.module} | [${b.file}](${indexLink(b.path)}) | ${b.verifiedAt || "-"} | ${b.codeAnchor || "-"} | ${b.drift.label} |`;
        })
        .join("\n")
    : "| - | - | - | - | - |";

  const goalRows = activeGoals.length
    ? activeGoals
        .map((g) => {
          const progress = g.cutCount ? `${g.completedCuts}/${g.cutCount}` : "-";
          return `| ${g.goalId || "-"} | ${g.baselineId || "-"} | ${progress} | ${g.isActive ? "active" : "done"} |`;
        })
        .join("\n")
    : "";

  const cutRows = activeCuts.length
    ? activeCuts
        .map((p) => `| ${p.module || "-"} | [${p.file}](${indexLink(join(layout.cutDir, p.file))}) | ${p.current || "-"} | ${p.next || "-"} |`)
        .join("\n")
    : "| - | - | - | - |";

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

${goalRows ? `## Active Goals

| Goal | Baseline | Progress | Status |
|---|---|---|---|
${goalRows}

` : ""}## Active Slices

| Module | Slice | Current | Next |
|---|---|---|---|
${cutRows}

## Snapshots

${layout.goalsDir ? `- Goals: ${activeGoals.length} active, ${archivedGoals.length} archived in \`${layout.goalsDir}/\`\n` : ""}- Surveys: ${surveys.length} file(s) in \`${layout.surveyDir}/\`
- Audits: ${audits.length} file(s) in \`${layout.auditDir}/\`
- Archived slices: ${archivedCuts.length} file(s) in \`${layout.cutArchiveDir}/\`

## Commands

罗盘脚本由 compass-workflow 插件提供，通过罗盘 skill 触发对应命令。
`;

  if (explicitWrite) {
    mkdirSync(dirname(join(cwd, layout.indexPath)), { recursive: true });
    writeFileSync(join(cwd, layout.indexPath), content);
    console.log(`Wrote ${layout.indexPath}`);
  } else {
    process.stdout.write(content);
  }
}
