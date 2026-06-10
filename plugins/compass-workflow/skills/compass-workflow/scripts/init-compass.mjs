#!/usr/bin/env node
// Initialize Compass Workflow in a repository.
// Safe by default: creates missing files/directories, updates a marked AGENTS.md
// section, and does not overwrite existing project truth files.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const skillRoot = dirname(scriptDir);
const VERSION = "0.2.4";

function usage() {
  return `Usage: node init-compass.mjs [--root <path>] [--force] [--claude-link] [--legacy-layout] [--version]

Options:
  --root <path>      Repository root to initialize. Defaults to current working directory.
  --force            Overwrite existing Compass templates and copied scripts.
  --claude-link      Create CLAUDE.md with @AGENTS.md when CLAUDE.md is missing.
  --legacy-layout    Use docs/能力基线 + docs/superpowers/plans + .claude/scripts layout.
  --version          Print version and exit.
`;
}

function parseArgs(argv) {
  const options = {
    root: process.cwd(),
    force: false,
    withClaude: false,
    legacyLayout: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--force") {
      options.force = true;
    } else if (arg === "--claude-link") {
      options.withClaude = true;
    } else if (arg === "--legacy-layout") {
      options.legacyLayout = true;
    } else if (arg === "--root") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("--root requires a path value.");
      }
      options.root = value;
      i += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log(usage());
      process.exit(0);
    } else if (arg === "--version") {
      console.log(VERSION);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  options.root = resolve(options.root);
  return options;
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  console.error("");
  console.error(usage());
  process.exit(1);
}

const cwd = options.root;
const force = options.force;
const withClaude = options.withClaude;
const legacyLayout = options.legacyLayout;

const layout = legacyLayout
  ? {
      name: "legacy",
      baselineDir: "docs/能力基线",
      cutDir: "docs/superpowers/plans",
      cutArchiveDir: "docs/superpowers/plans/archive",
      surveyDir: "docs/能力基线",
      auditDir: "docs/能力基线",
      workflowPath: "docs/engineering/能力基线工作流.md",
      scriptDir: ".claude/scripts",
      indexPath: "docs/能力基线/_index.md",
      baselineRef: "docs/能力基线/<模块>.md",
      cutRef: "docs/superpowers/plans/",
    }
  : {
      name: "v2",
      baselineDir: "docs/compass/baselines",
      cutDir: "docs/compass/cuts",
      cutArchiveDir: "docs/compass/cuts/archive",
      surveyDir: "docs/compass/surveys",
      auditDir: "docs/compass/audits",
      workflowPath: "docs/compass/workflow.md",
      scriptDir: "scripts/compass",
      indexPath: "docs/compass/index.md",
      baselineRef: "docs/compass/baselines/<module>.md",
      cutRef: "docs/compass/cuts/",
    };

function ensureDir(path) {
  if (!existsSync(path)) {
    mkdirSync(path, { recursive: true });
    return true;
  }
  return false;
}

function writeIfMissing(path, content) {
  if (existsSync(path) && !force) return false;
  ensureDir(dirname(path));
  writeFileSync(path, content);
  return true;
}

function copyIfMissing(src, dest) {
  ensureDir(dirname(dest));
  if (existsSync(dest) && !force) return false;
  copyFileSync(src, dest);
  return true;
}

const baselineTemplate = `# <模块中文名>（<代码模块名>）能力基线

<!-- baseline-id: <稳定英文/拼音 id，如 listing-generation；用于跨文件引用，尽量不改名> -->
<!-- baseline-paths: <本模块管辖的源码路径前缀，逗号分隔。例：backend/src/services/xxx, frontend/src/views/xxx> -->
<!-- verified-at: <YYYY-MM-DD> -->
<!-- code-anchor: <本次核对对应的代码 commit hash；无代码 commit 的纯补录写 none，并在最后核对说明依据> -->

> **这份文档记录 <模块> 模块的当前实现状态，不是历史意图。**
> 任何新对话的 AI 在改动本模块前**必读本文件**。
>
> **维护规则：** 本模块每次改动落地后，必须 \`/同步 <模块>\` 同步更新本文件对应条目。基线漂移 = 失去意义。
>
> 最后核对：<YYYY-MM-DD> @ commit <hash>（hash 指代码 commit，不是 sync 文档 commit）

---

## 模块定位

<一句话：这个模块干什么 + 在业务链里的位置 + 唯一/主要入口。>

## 一、对外能力（API / 入口）

<endpoint、页面、任务、CLI、外部调用方。>

## 二、行为契约

> 用「当 X → 应 Y」描述当前实际保证。可测的标 \`[可测]\`。

**正常路径：**
- 当 … → 应 …

**失败 / 边界：**
- 当 … → 应 …

**明确未保证（已知缺口）：**
- …

## 三、当前实现状态 ⚠️（意图与实现的差距）

1. **<原本预期>** → **<代码里的实际状态>**。

## 四、数据模型

<相关模型字段、约束、软引用、级联等。>

## 五、关键历史决策（重构别盲目推翻）

1. **<决策>** —— <理由>。

## 六、技术债 / 脆弱点清单（重构 backlog 候选）

1. <债> —— <影响>
`;

const planTemplate = `# <模块> <切片主题>

<!-- baseline-module: <对应基线文件名或 baseline-id> -->

> 切片来源：\`${layout.baselineRef}\`（债/差距第 X 条）。
> 日期：<YYYY-MM-DD>

## 目标（一句话）

<这个切片完成后，模块从「什么样」变成「什么样」。>

## 范围

**本切片做：**
1. …

**本切片明确不做（后续切片，登记在案）：**
- … —— <为什么推后 / 依赖什么>

## 技术方案

<采用的方案 + 关键取舍。引用基线数据模型和历史决策约束。>

## 任务拆分（按阶段，每阶段带验收）

### 阶段 0 · <名>
- [ ] <微任务，带文件 path:line>
- 验收：当 … → 应 …

### 阶段 N · 回写基线
- [ ] \`/同步 <模块>\`：更新基线对应条目，归档本 plan。

## 进度（进行中随手更新，换对话靠它接上）

- 当前进度：<做到哪个阶段 / 任务>
- 下一步：<紧接着做什么>
- 卡点 / 待决：<阻塞，或需用户拍板的>

## ✅ 验收清单（行为预期 + 边界场景）

**正常路径：**
- 当 … → 应 … \`[可测]\`

**失败 / 边界：**
- 当 … → 应 … \`[可测]\`

**不回归：**
- 当 … → 仍 …

## 风险

1. …
`;

const workflowDoc = `# 能力基线工作流

> 罗盘工作流用于长项目 AI 协作：给已有模块维护当前实现状态档案，避免跨会话失忆和文档漂移。

## 核心分层

- 能力基线：记录模块当前实现状态，放在 \`${layout.baselineRef}\`。
- 切片 plan：记录这次划出的可控变更单元，放在 \`${layout.cutRef}\`。
- Audit：只读核对基线是否仍可信。
- Sync：实施后把新的代码状态回写基线。

## 推荐目录

${legacyLayout ? `- 基线：\`docs/能力基线/\`
- 切片 plan：\`docs/superpowers/plans/\`
- 归档 plan：\`docs/superpowers/plans/archive/\`
- 脚本：\`.claude/scripts/\`` : `- 基线：\`docs/compass/baselines/\`
- 切片 plan：\`docs/compass/cuts/\`
- 归档 plan：\`docs/compass/cuts/archive/\`
- 模块扫描报告：\`docs/compass/surveys/\`
- audit 报告：\`docs/compass/audits/\`
- 脚本：\`scripts/compass/\``}

## 动作语义

| 动作 | 干什么 |
|---|---|
| 探查 | 陌生/高风险项目广浅扫描，产出模块报告和第一份基线建议 |
| 基线 | 建立/更新模块当前实现状态 |
| 切片 | 从基线差距/债务划出一个可控变更单元，写带验收的 plan |
| \`/同步 <模块>\` | 实施后回写基线并归档 plan |
| 审计 | 只读核对基线断言 vs 代码状态 |

## 三条铁律

1. 改已有复杂模块前，先读它的基线；没有且马上要动，就先建基线。
2. 跨多文件 / 改 contract / 数据模型 / 路由，先写切片 plan，确认后实施。
3. 改动落地后，必须 \`/同步\` 回写基线。

## 提交与锚点

- 代码状态和基线更新分开提交。
- 基线 \`code-anchor\` 指向代码 commit，不是 sync 文档 commit。
- \`baseline-paths\` 是 drift 脚本和 hook 判断模块归属的依据。
`;

const agentsSection = `<!-- compass-workflow:start -->
## 罗盘工作流 / 能力基线

本项目使用罗盘工作流管理长项目 AI 协作：\`${layout.indexPath}\` 是用户查看入口，\`${layout.baselineDir}/\` 记录模块当前实现状态，\`${layout.cutDir}/\` 记录切片 plan。

**强约束：**
1. 改已有复杂模块前，先读 \`${layout.baselineRef}\`；不存在且模块非平凡时，先建立基线。
2. 跨多文件 / 改 contract / 数据模型 / 路由的改造，先写切片 plan，经用户确认后再实施。
3. 改动落地后，必须 \`/同步 <模块>\` 回写基线并归档 plan。

**脚本触发：**
- 新建 / 更新 baseline、创建 / 归档切片、完成同步后，刷新罗盘首页：\`node ${layout.scriptDir}/compass-index.mjs --write\`
- \`/审计 <模块>\` 时，先跑：\`node ${layout.scriptDir}/baseline-freshness.mjs <模块>\`
- 用户询问整体罗盘健康度 / drift / 哪些基线过期时，跑：\`node ${layout.scriptDir}/baseline-drift-check.mjs\`
- 项目接入后、升级后或布局异常时，跑：\`node ${layout.scriptDir}/compass-doctor.mjs\`
- 想检查基线是否足够具体、可审计时，跑：\`node ${layout.scriptDir}/compass-baseline-lint.mjs\`
- 创建基线草稿时，优先跑：\`node ${layout.scriptDir}/compass-new-baseline.mjs --module <模块> --paths <源码路径>\`
- 创建切片草稿时，优先跑：\`node ${layout.scriptDir}/compass-new-cut.mjs --module <模块> --topic <主题>\`
- \`/探查\` 需要客观信号时，跑：\`node ${layout.scriptDir}/compass-survey-stats.mjs\`
- 小 bug / 单组件样式 / 一次性脚本等非罗盘场景，不需要跑罗盘脚本。

Codex 可通过自然语言触发本插件；Claude Code 可通过插件 skill 或项目本地命令使用同一套方法。项目规则以本 \`AGENTS.md\` 为准。
<!-- compass-workflow:end -->`;

function upsertAgents() {
  const path = join(cwd, "AGENTS.md");
  const start = "<!-- compass-workflow:start -->";
  const end = "<!-- compass-workflow:end -->";
  if (!existsSync(path)) {
    writeFileSync(path, `# AGENTS.md\n\n${agentsSection}\n`);
    return "created";
  }
  const current = readFileSync(path, "utf8");
  if (current.includes(start) && current.includes(end)) {
    const next = current.replace(new RegExp(`${start}[\\s\\S]*?${end}`), agentsSection);
    if (next !== current) writeFileSync(path, next);
    return "updated";
  }
  writeFileSync(path, `${current.replace(/\s*$/, "")}\n\n${agentsSection}\n`);
  return "appended";
}

function ensureClaudeLink() {
  const path = join(cwd, "CLAUDE.md");
  if (existsSync(path)) {
    const current = readFileSync(path, "utf8");
    return current.includes("@AGENTS.md") ? "already-linked" : "exists-unlinked";
  }
  if (!withClaude) return "skipped";
  writeFileSync(path, "# CLAUDE.md\n\n@AGENTS.md\n");
  return "created";
}

const created = [];

for (const dir of [
  layout.baselineDir,
  layout.cutArchiveDir,
  layout.surveyDir,
  layout.auditDir,
  layout.scriptDir,
]) {
  if (ensureDir(join(cwd, dir))) created.push(dir);
}

if (writeIfMissing(join(cwd, layout.baselineDir, "_template.md"), baselineTemplate)) {
  created.push(`${layout.baselineDir}/_template.md`);
}
if (legacyLayout && writeIfMissing(join(cwd, layout.baselineDir, "_模板.md"), baselineTemplate)) {
  created.push(`${layout.baselineDir}/_模板.md`);
}
if (writeIfMissing(join(cwd, layout.cutDir, "_template.md"), planTemplate)) {
  created.push(`${layout.cutDir}/_template.md`);
}
if (writeIfMissing(join(cwd, layout.workflowPath), workflowDoc)) {
  created.push(layout.workflowPath);
}

if (copyIfMissing(join(scriptDir, "baseline-freshness.mjs"), join(cwd, layout.scriptDir, "baseline-freshness.mjs"))) {
  created.push(`${layout.scriptDir}/baseline-freshness.mjs`);
}
if (copyIfMissing(join(scriptDir, "baseline-drift-check.mjs"), join(cwd, layout.scriptDir, "baseline-drift-check.mjs"))) {
  created.push(`${layout.scriptDir}/baseline-drift-check.mjs`);
}
if (copyIfMissing(join(scriptDir, "compass-index.mjs"), join(cwd, layout.scriptDir, "compass-index.mjs"))) {
  created.push(`${layout.scriptDir}/compass-index.mjs`);
}
if (copyIfMissing(join(scriptDir, "compass-doctor.mjs"), join(cwd, layout.scriptDir, "compass-doctor.mjs"))) {
  created.push(`${layout.scriptDir}/compass-doctor.mjs`);
}
if (copyIfMissing(join(scriptDir, "compass-baseline-lint.mjs"), join(cwd, layout.scriptDir, "compass-baseline-lint.mjs"))) {
  created.push(`${layout.scriptDir}/compass-baseline-lint.mjs`);
}
if (copyIfMissing(join(scriptDir, "compass-new-cut.mjs"), join(cwd, layout.scriptDir, "compass-new-cut.mjs"))) {
  created.push(`${layout.scriptDir}/compass-new-cut.mjs`);
}
if (copyIfMissing(join(scriptDir, "compass-new-baseline.mjs"), join(cwd, layout.scriptDir, "compass-new-baseline.mjs"))) {
  created.push(`${layout.scriptDir}/compass-new-baseline.mjs`);
}
if (copyIfMissing(join(scriptDir, "compass-survey-stats.mjs"), join(cwd, layout.scriptDir, "compass-survey-stats.mjs"))) {
  created.push(`${layout.scriptDir}/compass-survey-stats.mjs`);
}
if (copyIfMissing(join(scriptDir, "compass-migrate-legacy.mjs"), join(cwd, layout.scriptDir, "compass-migrate-legacy.mjs"))) {
  created.push(`${layout.scriptDir}/compass-migrate-legacy.mjs`);
}

if (writeIfMissing(join(cwd, layout.indexPath), `# Compass Index

> Run \`node ${layout.scriptDir}/compass-index.mjs --write\` to refresh this dashboard.

## Current Truth

Baselines live in \`${layout.baselineDir}/\`.

## Active Slices

Active slice plans live in \`${layout.cutDir}/\`; completed slices move to \`${layout.cutArchiveDir}/\`.

## Snapshots

Surveys live in \`${layout.surveyDir}/\`; audits live in \`${layout.auditDir}/\`.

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
`)) {
  created.push(layout.indexPath);
}

const agentsStatus = upsertAgents();
const claudeStatus = ensureClaudeLink();

console.log("Compass Workflow initialized.");
console.log(`Layout: ${layout.name}`);
console.log(`AGENTS.md: ${agentsStatus}`);
console.log(`CLAUDE.md: ${claudeStatus}`);
if (created.length) {
  console.log("\nCreated/updated:");
  created.forEach((p) => console.log(`  - ${p}`));
} else {
  console.log("\nNo template/script files changed.");
}
console.log("\nNext: ask the agent to 探查 an unfamiliar project, or 建立基线 for the first module you want under control.");
