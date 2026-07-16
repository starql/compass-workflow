#!/usr/bin/env node
// Initialize Compass Workflow in a repository.
// Safe by default: creates missing files/directories, updates a marked AGENTS.md
// section, and does not overwrite existing project truth files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
const VERSION = "0.4.3";

function usage() {
  return `Usage: node init-compass.mjs [--root <path>] [--force] [--claude-link] [--legacy-layout] [--version]

Options:
  --root <path>      Repository root to initialize. Defaults to current working directory.
  --force            Overwrite existing Compass templates.
  --claude-link      Create CLAUDE.md with @AGENTS.md when CLAUDE.md is missing.
  --legacy-layout    Use docs/能力基线 + docs/superpowers/plans layout.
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
      indexPath: "docs/能力基线/_index.md",
      baselineRef: "docs/能力基线/<模块>.md",
      cutRef: "docs/superpowers/plans/",
    }
  : {
      name: "v2",
      baselineDir: "docs/compass/baselines",
      cutDir: "docs/compass/cuts",
      cutArchiveDir: "docs/compass/cuts/archive",
      goalsDir: "docs/compass/goals",
      goalsArchiveDir: "docs/compass/goals/archive",
      surveyDir: "docs/compass/surveys",
      auditDir: "docs/compass/audits",
      workflowPath: "docs/compass/工作流.md",
      indexPath: "docs/compass/首页.md",
      baselineRef: "docs/compass/baselines/<module>.md",
      cutRef: "docs/compass/cuts/",
      goalsRef: "docs/compass/goals/",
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


const baselineTemplate = `# <模块中文名>（<代码模块名>）能力基线

<!-- baseline-id: <稳定英文/拼音 id，如 listing-generation；用于跨文件引用，尽量不改名> -->
<!-- baseline-paths: <本模块管辖的源码路径前缀，逗号分隔。例：backend/src/services/xxx, frontend/src/views/xxx> -->
<!-- verified-at: <YYYY-MM-DD> -->
<!-- code-anchor: <本次核对对应的代码 commit hash；无代码 commit 的纯补录写 none，并在最后核对说明依据> -->

> **这份文档记录 <模块> 模块的当前实现事实，不记录计划、愿望或本轮进度。**
> 任何新对话的 AI 在改动本模块前**必读本文件**。
>
> **维护规则：** 改动改变基线断言（模块职责、接口 contract、数据模型、路由、权限、持久化、跨模块行为、核心流程、明确行为契约或维护判断）时，用自然语言触发“罗盘同步 <模块> 基线”更新本文件对应条目。小 bug、小样式、文案、日志、测试补充、局部防御性修复或纯机械改名，没有改变上述断言时可跳过或延迟同步。
>
> 最后核对：<YYYY-MM-DD> @ commit <hash>（hash 指代码 commit，不是 sync 文档 commit）

---

## 模块定位

<一句话：这个模块干什么 + 在业务链里的位置 + 唯一/主要入口。>

## 一、对外能力（API / 入口）

<endpoint、页面、任务、CLI、外部调用方。>

## 二、技术节点

| 节点 | 路径 | 当前职责 | 改动风险 |
|---|---|---|---|
| <稳定关键节点> | <path> | <当前职责> | <影响哪些契约/流程> |

只放稳定关键节点，不放完整文件树。

## 三、行为契约

> 用「当 X → 应 Y」描述当前实际保证。可测的标 \`[可测]\`。

**正常路径：**
- 当 … → 应 …

**失败 / 边界：**
- 当 … → 应 …

**明确未保证（已知缺口）：**
- …

## 四、当前实现状态 ⚠️（意图与实现的差距）

1. **<原本预期>** → **<代码里的实际状态>**。

## 五、数据模型与持久化

<相关模型字段、配置文件、文件存储位置、约束、软引用、级联或缺失约束。>

## 六、依赖与边界

<外部服务、旧链路、新链路、运行时、构建器、生成器、权限/配置边界。>

## 七、关键历史决策（重构别盲目推翻）

1. **<决策>** —— <理由>。

只放仍影响当前维护判断的决策。

## 八、技术债 / 脆弱点清单（重构 backlog 候选）

1. <债> —— <影响>

## 不写入本基线

- 本轮完成了什么。
- 下一步计划。
- cut 任务列表。
- 临时 QA 截图和人工待判断。
- 已解决且不再影响维护的历史问题。
- 大段源码索引或完整文件树。
`;

const planTemplate = `# <模块> <切片主题>

<!-- baseline-module: <对应基线文件名或 baseline-id> -->

> 切片来源：\`${layout.baselineRef}\`（债/差距第 X 条）。
> 日期：<YYYY-MM-DD>

> **核心问题**：<一句话描述当前模块存在的具体问题或差距，以及为什么现在需要解决它。>

## 目标（一句话）

<这个切片完成后，模块从「什么样」变成「什么样」。>

## 范围

**本切片做：**
1. …

**本切片明确不做（后续切片，登记在案）：**
- … —— <为什么推后 / 依赖什么>

## 技术方案

<采用的方案 + 关键取舍。引用基线技术节点、数据模型、依赖边界和历史决策约束。>

## 任务拆分（按阶段，每阶段带验收）

### 阶段 0 · <名>
- [ ] <微任务，带文件 path:line>
- 验收：当 … → 应 …

### 阶段 N · 回写基线
- [ ] 判断本切片是否改变基线断言；若改变，用自然语言触发“罗盘同步 <模块> 基线”，更新基线对应条目并归档本 plan。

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

const goalTemplate = `# 规划目标：<目标名>

<!-- goal-id: <稳定英文标识> -->
<!-- based-on-baseline: <对应基线的 baseline-id> -->
<!-- module: <关联模块名> -->
<!-- created: <YYYY-MM-DD> -->
<!-- status: active -->

> 规划目标 ≠ 切片目标（\`## 目标（一句话）\`）。规划目标是跨切片的长期追踪链，记录基线差距 → 切片序列 → 完成标准；切片目标是单次变更的局部产出描述。

## 基线差距分析

当前基线（baseline-id: <xxx>）记录：<现状>。
目标状态：<期望>。

## 切片执行记录

| # | 切片 | 状态 | 完成后基线变化 |
|---|---|---|---|
| 1 | <切片主题> | ⏳ 待开始 | - |

## 验收标准

**正常路径：**
- 当 ... → 应 ...

**边界：**
- 当 ... → 应 ...

## 不在此目标范围

- ... —— 独立目标

## 完成宣告

当上述切片全部完成且验收标准全部满足时，此目标完成。将本文件移至 \`${layout.goalsArchiveDir || "docs/compass/goals/archive/"}\`。
`;

const workflowDoc = `# 能力基线工作流

> 罗盘工作流用于长项目 AI 协作：给已有模块维护当前实现状态档案，避免跨会话失忆和文档漂移。

## 核心分层

- 能力基线：记录模块当前实现状态，放在 \`${layout.baselineRef}\`。
- 切片 plan：记录这次划出的可控变更单元，放在 \`${layout.cutRef}\`。
- 规划目标：记录跨切片的长期目标，串联基线差距、切片序列和完成标准，放在 \`${layout.goalsRef || "docs/compass/goals/"}\`。规划目标 ≠ 切片目标（切片模板的 \`## 目标（一句话）\` 段），前者是跨切片的长期追踪链，后者是单次变更的局部产出描述。
- Audit：只读核对基线是否仍可信。
- Sync：改变基线断言后把新的代码状态回写基线；小改可跳过或延迟同步。

## 默认执行原则

罗盘默认按下面五条工作，避免把简单事做复杂：

- 先想清楚再动手：不确定先读基线、先探查或向用户确认，不靠猜。
- 先定边界：每个切片都要写清楚做什么、不做什么、怎么验收。
- 只改必要部分：只动和当前切片直接相关的文件，范围外问题登记为后续切片。
- 优先简单方案：如果有更小、更直接且不损失清晰度的做法，先提出来再决定。
- 优先最小相关验证：先跑和当前切片直接相关的检查；全量测试/构建只在用户要求、提交/发版前或改动影响全局契约时运行，重复全量验证需说明触发原因。
- 外部服务发布前要做非敏感形状校验：COS/OSS/S3、支付、短信、登录等场景不能只看配置存在；检查 key/token 的前缀、长度、占位符和引号等形状，不打印密钥，并说明是仅本地预检还是已经实际连通/实际发布。
- 工作区干净不等于提交边界干净：commit 前如果存在多主题未提交改动，先按文件和主题列出将提交内容；包含非本轮任务内容时，先确认一起提交还是拆分提交。
- 罗盘收工会在同步判断和最小相关验证后自动 commit：只有当前改动是本轮单一主题且提交边界清楚时才提交；多主题、非本轮改动、验证失败或同步未完成时，先列出文件和原因，等待用户确认。

## 语义化入口

| 入口 | 语义 | 条件执行边界 |
|---|---|---|
| 罗盘接入 | 初始化、升级、doctor 体检 | 先检测项目状态；健康只汇报，缺失或旧规则才修改 |
| 罗盘开工 | 修改前理解现状和边界 | 先读基线；若发现 active cut，先给推荐继续项；范围不清才探查，没有可信基线才新建，复杂变更才切片 |
| 罗盘收工 | 实现后判断同步、验证和提交 | 先看 diff；改变基线断言才同步，小改可跳过或延迟；边界清楚时自动 commit |
| 旧基线结构升级 | 用户确认后升级已有基线结构 | 先创建升级切片；不伪造技术节点，不把历史进展改写成当前事实 |
| 对话分析 | 导出 Codex 会话并分析罗盘使用 | 独立自然语言触发，只读导出和分析，不参与日常开工/收工 |

升级罗盘后建议新开会话；如果旧会话仍显示旧版本、旧规则或旧缓存路径，再重启 Codex。

自动更新 Compass 插件只更新插件包本身，不会自动改写项目规则；刷新项目 \`AGENTS.md\`、模板和 workflow 仍需运行 \`compass-upgrade.mjs --root <project>\` 或自然语言触发“罗盘升级这个项目”。

## 推荐目录

${legacyLayout ? `- 基线：\`docs/能力基线/\`
- 切片 plan：\`docs/superpowers/plans/\`
- 归档 plan：\`docs/superpowers/plans/archive/\`
- 脚本：由罗盘插件提供` : `- 基线：\`docs/compass/baselines/\`
- 切片 plan：\`docs/compass/cuts/\`
- 归档 plan：\`docs/compass/cuts/archive/\`
- 模块扫描报告：\`docs/compass/surveys/\`
- audit 报告：\`docs/compass/audits/\`
- 规划目标：\`${layout.goalsRef || "docs/compass/goals/"}\`
- 脚本：由罗盘插件提供`}

## 动作语义

| 动作 | 干什么 |
|---|---|
| 探查 | 陌生/高风险项目广浅扫描，产出模块报告和第一份基线建议 |
| 基线 | 建立/更新模块当前实现状态 |
| 切片 | 从基线差距/债务划出一个可控变更单元，写带验收的 plan |
| 罗盘同步 <模块> 基线 | 改变基线断言后回写基线并归档 plan |
| 审计 | 只读核对基线断言 vs 代码状态 |
| 规划目标 | 建立/更新长期目标，串联基线差距、切片序列和完成标准 |

## 三条铁律

1. 改已有复杂模块前，先读它的基线；没有且马上要动，就先建基线。
2. 跨多文件 / 改 contract / 数据模型 / 路由，先写切片 plan，确认后实施。
3. 改动改变基线断言时，用自然语言触发“罗盘同步 <模块> 基线”回写基线；小 bug、小样式等细节修复可跳过或延迟同步。

## 旧基线结构升级

罗盘医生发现旧版基线结构时，只给建议，不直接修改基线。用户确认“用罗盘升级旧基线结构”后，先创建“旧基线升级新版结构”切片，再升级已有基线。

升级切片必须写清：

- 做：补齐新版章节结构；无法确认的技术节点、依赖边界或数据模型标注“待审计补充”。
- 不做：不伪造技术节点、不把历史进展改写成当前事实、不深度重写业务断言。
- 验收：罗盘医生不再报告旧版结构 warning；基线质量检查只剩真实内容质量问题。

## 提交与锚点

- 代码状态和基线更新分开提交。
- 基线 \`code-anchor\` 指向代码 commit，不是 sync 文档 commit。
- \`baseline-paths\` 是 drift 脚本和 hook 判断模块归属的依据。
`;

const agentWorkflowSection = `<!-- compass-agent-workflow:start -->
## 罗盘自动调用流程

本区块由 compass-workflow 维护，描述跨项目通用协作流程。项目命令、禁止事项、目录结构、业务术语、baseline 路径映射等项目事实规则，应维护在本文件其他章节。

### 语义化入口

- 罗盘接入：初始化、升级、doctor 体检；先检测项目状态，健康只汇报，缺失或旧规则才修改。
- 罗盘开工：修改前理解现状和边界；先跑 compass-index.mjs 拿全局快照，若存在活跃的规划目标先读目标文档对齐全局进度，再定向读目标模块基线，若该模块有 active cut 先给推荐继续项，条件执行探查、建基线或切片。
- 罗盘收工：实现后判断同步、验证和提交；先看 diff，改变基线断言才同步，小改可跳过或延迟；同步判断和最小相关验证完成后，若改动属于本轮单一主题且提交边界清楚，自动 commit；若存在多主题、非本轮改动、验证失败或同步未完成，先汇报并等待确认。
- 旧基线结构升级：罗盘医生发现旧版结构后，用户确认“用罗盘升级旧基线结构”才执行；先创建升级切片，确认后再改已有基线。
- 对话分析：独立自然语言触发，只读导出 Codex 会话并分析罗盘使用，不参与日常开工/收工。
- 罗盘目标：创建/查看长期规划目标，串联基线差距、切片序列和完成标准。

### 任务分级

1. **直接执行**：小 bug、单组件样式、文案、补类型、补测试、lint、一次性脚本。
2. **先读基线**：已有复杂模块的小范围行为修正，先读对应能力基线再改。
3. **先写切片**：跨多文件、改 contract、数据模型、路由、权限、持久化、核心流程或跨模块行为，先写切片 plan，经用户确认后实施。
4. **先建基线**：模块现实不清、没有可信基线，且马上要改非平凡模块时，先建立基线。
5. **先读目标**：罗盘开工时若存在活跃的规划目标，先读目标文档对齐全局进度，再决定下一步动作。

### 执行原则

- 优先最小相关验证：先跑和当前切片直接相关的检查；全量测试/构建只在用户要求、提交/发版前或改动影响全局契约时运行，重复全量验证需说明触发原因。
- 罗盘开工发现多个 active cut 时，不要只让用户重新指定任务；按最近更新、状态和当前目标给出一个推荐继续项，并说明可改选其他任务。
- 罗盘升级后建议新开会话；如果旧会话仍显示旧版本、旧规则或旧缓存路径，再重启 Codex。
- 外部服务发布前要做非敏感形状校验：不能只看配置存在；检查 key/token 的前缀、长度、占位符和引号等形状，不打印密钥，并说明是仅本地预检还是已经实际连通/实际发布。
- 工作区干净不等于提交边界干净：commit 前如果存在多主题未提交改动，先按文件和主题列出将提交内容；包含非本轮任务内容时，先确认一起提交还是拆分提交。
- 罗盘收工会在同步判断和最小相关验证后自动 commit：只有当前改动是本轮单一主题且提交边界清楚时才提交；多主题、非本轮改动、验证失败或同步未完成时，先列出文件和原因，等待用户确认。

### 罗盘边界

- baseline 记录当前实现状态，不记录愿望。
- cut 记录本次变更意图和验收，不改 baseline。
- goal 记录跨切片的长期目标，串联基线差距、切片序列和完成标准；允许搁置和过期。
- audit / doctor 是只读检查，不修改项目文件。
- sync / upgrade 会修改文件：sync 回写模块基线，upgrade 刷新项目罗盘规则和模板。

### sync 判断

只有改变基线断言时才同步：模块职责、接口 contract、数据模型、路由、权限、持久化、跨模块行为、核心流程、明确写入基线的行为契约或维护判断。

小 bug、小样式、文案、日志、测试补充、局部防御性修复或纯机械改名，未改变基线断言时可跳过或延迟同步。

### 完成汇报

每次收尾说明：

- \`sync 状态：已完成 / 不需要 / 需要后续处理\`
- \`commit 状态：已提交 / 无需提交 / 需要确认\`
- \`理由：...\`
- \`后续动作：无 / 建议同步 <模块>\`
<!-- compass-agent-workflow:end -->`;

const agentsSection = `<!-- compass-workflow:start -->
## 罗盘工作流 / 能力基线

本项目使用罗盘工作流管理长项目 AI 协作：\`${layout.indexPath}\` 是用户查看入口，\`${layout.baselineDir}/\` 记录模块当前实现状态，\`${layout.cutDir}/\` 记录切片 plan。

**强约束：**
1. 改已有复杂模块前，先读 \`${layout.baselineRef}\`；不存在且模块非平凡时，先建立基线。
2. 跨多文件 / 改 contract / 数据模型 / 路由的改造，先写切片 plan，经用户确认后再实施。
3. 改动改变基线断言时，用自然语言触发“罗盘同步 <模块> 基线”回写基线并归档 plan；小 bug、小样式、文案、日志、测试补充、局部防御性修复或纯机械改名，未改变基线断言时可跳过或延迟同步。

**罗盘命令通过 compass-workflow 插件 skill 触发：**
- 刷新罗盘首页、检查漂移、审计基线：使用“罗盘审计 <模块>”“罗盘同步 <模块> 基线”等自然语言
- 创建基线/切片草稿、检查健康度：通过罗盘 skill 触发对应脚本
- 小 bug / 单组件样式 / 一次性脚本等非罗盘场景，不需要跑罗盘脚本。

Codex 可通过自然语言触发本插件；Claude Code 可通过插件 skill 使用同一套方法。项目规则以本 \`AGENTS.md\` 为准。
<!-- compass-workflow:end -->`;

const projectRulesSkeleton = `## 项目规则

> 本区块记录项目事实；罗盘升级不会覆盖。请只写本项目可验证的信息，不写通用协作流程。

### 项目概览
- 项目用途：
- 主要技术栈：
- 主要入口：

### 常用命令
- 安装：
- 开发：
- focused 测试：
- 全量测试：
- 构建：
- 发布/部署：

### 验证策略
- 小改：
- 复杂模块改动：
- 提交前：
- 发版前：
- 可复用最近验证结果的情况：

### 外部服务与密钥
- 涉及服务：
- 配置文件：
- 非敏感形状校验：
- 禁止打印：

### 模块与基线映射
- 模块 A：
- 模块 B：

### 业务术语
- 术语 A：
- 术语 B：

### 禁止事项
- 不要：

### 提交与工作区
- 多主题改动：
- 生成物：
- 不应提交的文件：`;

const projectRuleHeadings = [
  "### 项目概览",
  "### 常用命令",
  "### 验证策略",
  "### 外部服务与密钥",
  "### 模块与基线映射",
  "### 业务术语",
  "### 禁止事项",
  "### 提交与工作区",
];

function upsertMarkedSection(content, section, start, end, insertBefore = null) {
  if (content.includes(start) && content.includes(end)) {
    return content.replace(new RegExp(`${start}[\\s\\S]*?${end}`), section);
  }
  if (insertBefore && content.includes(insertBefore)) {
    const index = content.indexOf(insertBefore);
    return `${content.slice(0, index).replace(/\s*$/, "")}\n\n${section}\n\n${content.slice(index)}`;
  }
  return `${content.replace(/\s*$/, "")}\n\n${section}\n`;
}

function ensureProjectRulesSkeleton(content) {
  if (!content.includes("\n## 项目规则") && !content.startsWith("## 项目规则")) {
    return `${content.replace(/\s*$/, "")}\n\n${projectRulesSkeleton}\n`;
  }
  const missingBlocks = projectRuleHeadings
    .filter((heading) => !content.includes(heading))
    .map(projectRuleSectionBlock)
    .filter(Boolean);
  if (missingBlocks.length === 0) return content;
  const match = content.match(/(^|\n)## 项目规则\s*\n/);
  if (!match) return content;
  const sectionStart = (match.index || 0) + match[0].length;
  const rest = content.slice(sectionStart);
  const nextTopLevel = rest.search(/\n## (?!#)/);
  const insertAt = nextTopLevel === -1 ? content.length : sectionStart + nextTopLevel;
  const prefix = content.slice(0, insertAt).replace(/\s*$/, "");
  const suffix = content.slice(insertAt);
  return `${prefix}\n\n${missingBlocks.join("\n\n")}${suffix}`;
}

function projectRuleSectionBlock(heading) {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = projectRulesSkeleton.match(new RegExp(`(^|\\n)${escaped}[\\s\\S]*?(?=\\n### |$)`));
  return match ? match[0].trim() : "";
}

function upsertAgents() {
  const path = join(cwd, "AGENTS.md");
  const workflowStart = "<!-- compass-workflow:start -->";
  const workflowEnd = "<!-- compass-workflow:end -->";
  const agentStart = "<!-- compass-agent-workflow:start -->";
  const agentEnd = "<!-- compass-agent-workflow:end -->";
  if (!existsSync(path)) {
    writeFileSync(path, `# AGENTS.md\n\n${agentWorkflowSection}\n\n${agentsSection}\n\n${projectRulesSkeleton}\n`);
    return "created";
  }
  const current = readFileSync(path, "utf8");
  let next = upsertMarkedSection(current, agentWorkflowSection, agentStart, agentEnd, workflowStart);
  next = upsertMarkedSection(next, agentsSection, workflowStart, workflowEnd);
  next = ensureProjectRulesSkeleton(next);
  if (next !== current) writeFileSync(path, next);
  if (current.includes(workflowStart) || current.includes(agentStart)) return "updated";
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
]) {
  if (ensureDir(join(cwd, dir))) created.push(dir);
}

if (layout.goalsDir) {
  if (ensureDir(join(cwd, layout.goalsDir))) created.push(layout.goalsDir);
  if (ensureDir(join(cwd, layout.goalsArchiveDir))) created.push(layout.goalsArchiveDir);
}

if (writeIfMissing(join(cwd, layout.baselineDir, "_模板.md"), baselineTemplate)) {
  created.push(`${layout.baselineDir}/_模板.md`);
}
if (legacyLayout && writeIfMissing(join(cwd, layout.baselineDir, "_模板.md"), baselineTemplate)) {
  created.push(`${layout.baselineDir}/_模板.md`);
}
if (writeIfMissing(join(cwd, layout.cutDir, "_模板.md"), planTemplate)) {
  created.push(`${layout.cutDir}/_模板.md`);
}
if (layout.goalsDir && writeIfMissing(join(cwd, layout.goalsDir, "_模板.md"), goalTemplate)) {
  created.push(`${layout.goalsDir}/_模板.md`);
}
if (writeIfMissing(join(cwd, layout.workflowPath), workflowDoc)) {
  created.push(layout.workflowPath);
}

if (writeIfMissing(join(cwd, layout.indexPath), `# Compass Index

> 罗盘脚本由 compass-workflow 插件提供，通过罗盘 skill 触发。

## Current Truth

Baselines live in \`${layout.baselineDir}/\`.

## Active Slices

Active slice plans live in \`${layout.cutDir}/\`; completed slices move to \`${layout.cutArchiveDir}/\`.

## Snapshots

Surveys live in \`${layout.surveyDir}/\`; audits live in \`${layout.auditDir}/\`.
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
  console.log("\nNo template files changed.");
}
console.log("\nNext: ask the agent to 探查 an unfamiliar project, or 建立基线 for the first module you want under control.");
