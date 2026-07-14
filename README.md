# Compass Workflow（罗盘工作流）

给 AI 编码长项目使用的项目导航系统——把「当前实现状态」与「计划意图」分离，让 AI 在长项目里不靠记忆和猜测工作。

## 解决什么问题

长项目失控，往往不是因为没文档，而是因为文档里混了太多东西：以前打算做什么、实际后来做成了什么、哪些功能真的接通了、哪些 plan 已经过期、哪些历史坑不能随便推翻。

时间一长变成：

> 代码是现实，plan 是愿望，文档是历史，AI 记忆是幻觉，人也不确定哪个能信。

罗盘的答案：**把「当前实现状态」写进仓库。改复杂模块前先看基线；改动改变基线断言时，再把新的代码状态写回去。**

## 五个动作

| 动作 | 干什么 |
|---|---|
| 探查 | 陌生或高风险项目的模块扫描，产出模块报告和第一份基线建议 |
| 基线 | 建立/更新模块当前实现状态（以代码为唯一依据） |
| 切片 | 从基线差距/债务划出一个可控变更单元，写带验收清单的实施 plan |
| 规划目标 | 建立跨切片的长期目标，串联基线差距、切片序列和完成标准 |
| 同步 | 改变基线断言后回写基线并归档切片 plan |
| 审计 | 只读核对基线断言 vs 代码状态，产出一致性报告 |

一句话区分：

> 基线 = 当前地图，切片 = 可控变更单元，规划目标 = 长期路线图，同步 = 施工后更新地图，审计 = 检查地图有没有过期，探查 = 迷路时先看全局。

## 安装

罗盘建议作为插件安装到日常使用的 agent 环境里。支持 Claude Code、Grok Build、Codex 三端。项目级采用通过 `init-compass` 按项目决定。

### Claude Code Plugin

```bash
claude plugin marketplace add starql/compass-workflow
claude plugin install compass-workflow@gylc --scope user
```

安装后重启 Claude Code 或新开会话。

更新（两步：先刷新 marketplace 索引，再升级插件）：

```bash
claude plugin marketplace update gylc
claude plugin update compass-workflow@gylc
```

如果 marketplace 更新失败，移除后重新添加（注意：移除 marketplace 会连带卸载插件，所以恢复流程需三步）：

```bash
claude plugin marketplace remove gylc
claude plugin marketplace add starql/compass-workflow
claude plugin install compass-workflow@gylc --scope user
```

### Grok Build Plugin

Grok Build（`grok` CLI）原生兼容 Claude Code 的插件生态，包括 skills、CLAUDE.md 和 marketplace。

先安装 Grok Build：

```bash
curl -fsSL https://x.ai/cli/install.sh | bash
grok login
```

如果通过代理访问，设置环境变量：

```bash
export http_proxy=http://127.0.0.1:7890
export https_proxy=http://127.0.0.1:7890
```

安装罗盘插件：

```bash
grok plugin marketplace add starql/compass-workflow
grok plugin install starql/compass-workflow#plugins/compass-workflow --trust
```

安装后重启 Grok Build 或新开会话。

更新（两步：先刷新 marketplace 索引，再升级插件）：

```bash
grok plugin marketplace update gylc
grok plugin update compass-workflow
```

如果 marketplace 更新失败，移除后重新添加：

```bash
grok plugin marketplace remove gylc
grok plugin marketplace add starql/compass-workflow
grok plugin install starql/compass-workflow#plugins/compass-workflow --trust
```

Grok Build 与 Claude Code/Codex 共用 `AGENTS.md` 和 `CLAUDE.md`，初始化后的项目结构无需额外配置即可在三端使用。

### Codex Plugin

```bash
codex plugin marketplace add starql/compass-workflow --ref main
codex plugin add compass-workflow@gylc
```

安装或升级后建议新开会话；如果旧会话仍显示旧版本、旧规则或旧缓存路径，再重启 Codex。

更新：

```bash
codex plugin marketplace upgrade gylc
codex plugin add compass-workflow@gylc
```

如果这是私有仓库，需要先配置访问权限：

```bash
gh auth login -h github.com
gh auth setup-git
# 或者
export GH_TOKEN=...
```

## 初始化项目

在目标项目根目录对 agent 说「使用罗盘初始化这个项目」。这是推荐方式，Claude Code 和 Codex 插件都会从插件内找到初始化脚本。

开发本仓库时，也可以直接运行源码脚本：

```bash
node plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs
```

指定目标路径：

```bash
node plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs --root /path/to/project
```

选项：

- `--force`：覆盖已有罗盘模板/脚本
- `--claude-link`：创建 `CLAUDE.md` 并写入 `@AGENTS.md` 引用
- `--legacy-layout`：使用旧版 `docs/能力基线/` + `docs/superpowers/plans/` 布局

初始化后不要立刻给所有模块建基线——要动哪个复杂模块，才给哪个模块建基线。项目陌生或已失控，先说“用罗盘探查这个项目”。

### 罗盘自动调用流程

初始化和升级会维护 `AGENTS.md` 里的 `compass-agent-workflow` 标准区块，正式名称是「罗盘自动调用流程」。它只负责通用协作流程：任务分级、罗盘命令边界、sync 判断标准、doctor / upgrade 边界、收工自动 commit，以及 `sync 状态 / commit 状态 / 理由 / 后续动作` 的收尾汇报格式。

项目事实规则仍由项目自己的 `AGENTS.md` 章节维护，例如项目命令、禁止事项、目录结构、业务术语、baseline 路径映射、环境和部署约定。罗盘升级只替换 marked block，不应该覆盖这些项目事实规则。

如果 `AGENTS.md` 缺少项目事实章节，初始化和升级会追加一个 `## 项目规则` 通用骨架，但不会替你编写项目事实，也不会覆盖已有 `## 项目规则`。

需要填入具体规则时，可以说“罗盘补项目规则”。罗盘会运行 `compass-project-rules.mjs`，根据 `package.json`、README、罗盘首页和 baselines 生成候选项目事实，并标注 `已验证`、`推断`、`待确认`；它只更新自动候选区块，不覆盖已有项目规则。

通用骨架包含：

- 项目概览
- 常用命令
- 验证策略
- 外部服务与密钥
- 模块与基线映射
- 业务术语
- 禁止事项
- 提交与工作区

### 语义化入口

用户日常只需要记 3 个主入口；对话分析是独立工具，不并入日常收尾：

| 入口 | 什么时候说 | 条件执行边界 |
|---|---|---|
| 罗盘接入 | 初始化、升级、体检罗盘 | 先检测项目状态；健康则只汇报，缺失或旧规则才 init / upgrade / doctor |
| 罗盘开工 | 准备修改复杂模块或模糊需求 | 先读基线；若发现活跃目标，先读目标对齐全局进度；若发现 active cut，先给推荐继续项；范围不清才探查，没有可信基线才新建，复杂变更才写切片 |
| 罗盘收工 | 实现后判断同步、验证和提交 | 先看 diff；改变基线断言才同步，小改可跳过或延迟；边界清楚时自动 commit |
| 罗盘目标 | 创建/查看长期规划目标 | 创建跨切片的追踪链，串联基线差距和完成标准 |
| 对话分析 | 导出 Codex 会话并分析罗盘使用 | 独立自然语言触发，只读导出和分析，不参与日常开工/收工 |

这些入口是给用户降心智的说法，不废弃原来的自然语言触发方式。你仍然可以直接说“给 <模块> 建立能力基线”“审计 <模块> 的基线”“导出这些 Codex 会话并分析罗盘使用情况”。

罗盘开工发现多个 active cut 时，不要只让用户重新指定任务；应按最近更新、状态和当前目标给出一个推荐继续项，并说明也可以改选其他任务。

## Hook 兜底

`compass-workflow` 插件自带 Stop 事件 hook：`plugins/compass-workflow/hooks/hooks.json` 会调用插件内的 `baseline-guard.mjs`，在对话收尾时检查“源码改了但能力基线没同步”的风险。

插件还会通过 hook 做自动更新 Compass 插件的失败开放检查。这个检查只处理插件包本身，**不会自动改写项目规则**；需要刷新项目 `AGENTS.md`、模板和 workflow 时，仍要手动运行 `compass-upgrade.mjs --root <project>` 或用自然语言说“罗盘升级这个项目”。

平时 Stop hook 只做轻提醒，并对同一工作区同一批模块降频；它提醒的是“可能有漂移”，不是要求每个小改都立刻回写。提交/发版前强检查可以手动运行：

```bash
node scripts/compass/baseline-guard.mjs --strict
```

旧版本曾支持通过 `init-compass --with-hooks` 安装项目级 `.claude/hooks/`。该方式已退役；旧项目若保留了 `.claude/hooks/baseline-guard.mjs` 和 `.claude/settings.json` 中对应 Stop hook，可删除它们以避免重复提醒。

## 默认执行原则

罗盘默认按下面五条工作，避免把简单事做复杂：

- 先想清楚再动手：不确定先读基线、先探查或向用户确认，不靠猜。
- 先定边界：每个切片都要写清楚做什么、不做什么、怎么验收。
- 只改必要部分：只动和当前切片直接相关的文件，范围外问题登记为后续切片。
- 优先简单方案：如果有更小、更直接且不损失清晰度的做法，先提出来再决定。
- 优先最小相关验证：先跑和当前切片直接相关的检查；全量测试/构建只在用户要求、提交/发版前或改动影响全局契约时运行，重复全量验证需说明触发原因。
- 外部服务发布前要做非敏感形状校验：COS/OSS/S3、支付、短信、登录等场景不能只看配置存在；应检查 key/token 的前缀、长度、占位符和引号等形状，不打印密钥，并说明是仅本地预检还是已经实际连通/实际发布。
- 工作区干净不等于提交边界干净：commit 前如果存在多主题未提交改动，先按文件和主题列出将提交内容；包含非本轮任务内容时，先确认一起提交还是拆分提交。
- 罗盘收工会在同步判断和最小相关验证后自动 commit：只有当前改动是本轮单一主题且提交边界清楚时才提交；多主题、非本轮改动、验证失败或同步未完成时，先列出文件和原因，等待用户确认。

## 核心概念

### 基线 和切片 plan 的区别

| | baseline（能力基线） | slice plan（切片计划） |
|---|---|---|
| 记录什么 | 模块当前实现状态 | 这次划出的可控变更单元 |
| 类比 | 当前地图 | 一块边界清楚的施工区域 |
| 能不能过期 | 不能，必须保持有效 | 进行中推进，完成后归档 |
| 谁写 | 以代码为唯一现实 | 以基线差距为候选菜单 |

baseline 最重要的规则：**只写当前实现状态，不写「想变成什么样」**。

同步最重要的规则：**改变基线断言才同步**。这里的断言包括模块职责、接口 contract、数据模型、路由、权限、持久化、跨模块行为、核心流程、明确写入基线的行为契约或维护判断。

### 活文档 vs 历史快照

| 目录 | 性质 | 过期是否正常 |
|---|---|---|
| `baselines/` | 当前实现状态 | ❌ 过期是问题 |
| `goals/` | 跨切片长期目标 | 应推进或归档 |
| `cuts/` | 进行中意图 | 应推进或归档 |
| `cuts/archive/` | 历史意图 | ✅ 允许过期 |
| `goals/archive/` | 已完成/废弃目标 | ✅ 允许过期 |
| `surveys/` | 日期快照 | ✅ 允许过期 |
| `audits/` | 日期验证快照 | ✅ 允许过期 |

## 核心循环

完整流程：

```text
探查 扫描模块
  ↓
基线 建当前实现状态
  ↓
切片 划出可控变更单元
  ↓
implement 实施
  ↓
同步 回写实现状态
  ↓
审计 需要时体检
```

日常熟悉项目通常只需：

```text
读 基线 → 切片 → implement → 同步
```

小 bug、小样式、文案、日志、测试补充、局部防御性修复、一次性脚本，不改变基线断言时不需要上罗盘。若改动落在已有基线模块里但只是细节修复，可以延迟同步，等切片完成、当天收尾或提交/发版前再批量处理。

## 初始化后的目录结构

默认 v2 布局：

```text
docs/compass/
├── 首页.md                   # 用户查看入口，罗盘仪表盘
├── 工作流.md                 # 本项目内的罗盘说明
├── baselines/               # 当前实现状态，不能随便过期
│   └── _模板.md
├── goals/                   # 规划目标，跨切片长期追踪链
│   ├── _模板.md
│   └── archive/             # 已完成/废弃目标
├── cuts/                    # 进行中的切片 plan
│   ├── _模板.md
│   └── archive/             # 已完成切片
├── surveys/                 # 模块扫描报告，日期快照
└── audits/                  # 审计报告，日期快照

scripts/compass/
├── compass-index.mjs        # 刷新 首页.md
├── baseline-freshness.mjs   # 查一个模块是否漂移
├── baseline-drift-check.mjs # 查所有模块是否漂移
├── compass-doctor.mjs       # 检查罗盘布局和元数据
├── compass-baseline-lint.mjs # 检查基线是否足够具体、可审计
├── compass-new-baseline.mjs # 创建基线草稿
├── compass-new-cut.mjs      # 创建切片草稿
├── compass-new-goal.mjs     # 创建规划目标草稿
├── compass-survey-stats.mjs # 给探查提供客观统计
└── compass-migrate-legacy.mjs # legacy 布局迁移到 v2
```

初始化还会创建或更新 `AGENTS.md`，写入项目级罗盘规则，让后续 agent 知道这个项目采用了罗盘。

## 日常使用

### 场景 A：准备改一个已有复杂模块

```
用罗盘给图片生成建基线
```

AI 读代码和历史文档 → 写 `docs/compass/baselines/图片生成.md` → 刷新 index → 高亮关键差距。

```
用罗盘给图片生成写一个切片，主题是接通真图预览
```

AI 只读基线 → 列候选切片 → 写切片 plan → 等你确认范围。

实施完成后：

```
罗盘同步 图片生成 基线
```

AI 更新基线、归档切片 plan、刷新 index。

只有当实现改变基线断言，或这个切片已经完成时，才需要做这一步；纯局部小修可以延迟同步或跳过。

### 场景 B：不确定哪些基线 还能信

```
用罗盘检查整体健康度
```

AI 跑 `node scripts/compass/baseline-drift-check.mjs`，告诉你哪些 fresh、哪些 drift。

### 场景 C：只修一个按钮样式

这种不用罗盘。直接改。

## 个人日常 OK 标准

当前版本先服务个人使用，不需要为了推广、团队采购或公开生态做额外治理。日常只守住几件事：

- 改插件源码、脚本、模板或 marketplace 元数据后，跑 `npm run check`。
- 给一个目标项目初始化或升级罗盘后，跑 `node scripts/compass/compass-doctor.mjs` 看布局和元数据是否健康。
- 写完或同步一份复杂基线后，可跑 `node scripts/compass/compass-baseline-lint.mjs` 看它是否足够具体、可审计。
- 改动涉及已有复杂模块时，先看基线；若改变基线断言，落地后同步基线并刷新 index。小 bug、小样式等细节修复可延迟同步或跳过。
- 发版前确保工作区只包含本次发布需要的文件，再用 `pnpm release`，脚本会自动 commit、tag 并 push。

## 用户从哪里看

罗盘初始化到目标项目后，人类入口是：

- `docs/compass/首页.md`：当前罗盘仪表盘，列出基线、活跃切片、归档和漂移状态。
- `docs/compass/baselines/`：模块当前实现状态。这里不能随便过期。
- `docs/compass/cuts/`：正在施工的切片 plan。
- `docs/compass/cuts/archive/`：已经完成的历史计划。
- `docs/compass/surveys/`：模块扫描报告，属于日期快照。
- `docs/compass/audits/`：审计报告，属于日期快照。

如果你只想快速判断项目是否还在掌控内，先看 `docs/compass/首页.md`。

## Skill 和项目文件的边界

插件里的 skill 是“方法和工具”，目标项目里的 `docs/compass/` 是“这个项目的真实地图”。

```text
插件 skill：教 agent 怎么做罗盘
目标项目 docs/compass/baselines：记录模块当前实现状态
目标项目 docs/compass/cuts：记录这次准备改什么
目标项目 AGENTS.md：告诉后续 agent 这个项目采用罗盘规则
```

所以插件升级不会自动改你项目里的基线。基线永远跟着目标项目走，进 git，由项目自己负责有效性。

## 在 Codex 和 Claude Code 里怎么用

两边的主工作流一样：

```text
初始化项目 → 建基线 → 写切片 → 实施 → 同步 → 需要时审计
```

差异在 hook：

| 环境 | 可用能力 | hook |
|---|---|---|
| Claude Code | 插件 skill、脚本、Stop hook | 对话收尾自动跑 `baseline-guard.mjs` 提醒漏同步 |
| Codex | 插件 skill、脚本、默认 prompt | 当前不依赖 Stop hook，agent 按需主动跑脚本 |
| Grok Build | 插件 skill、脚本、兼容 CLAUDE.md | 原生兼容 Claude Code hook，可与 Claude Code 共用同一 Stop hook |

换句话说，Claude Code 和 Grok Build 共享 hook 兜底；Codex 侧的可靠性主要来自 skill 规则和显式脚本调用。

## 新人最短上手路径

1. 接入项目时说：`使用罗盘初始化这个项目`，或更简单地说 `罗盘接入一下这个项目`
2. 准备改复杂模块时说：`罗盘开工，目标是 <模块/需求>`
3. 实现后说：`罗盘收工，检查是否需要同步基线并自动提交`

收尾汇报会包含 `sync 状态：已完成 / 不需要 / 需要后续处理`、`commit 状态：已提交 / 无需提交 / 需要确认`、理由和后续动作。若创建了 commit，会同时给出短 hash。
4. 需要底层动作时仍可直接说：`给 <模块> 建立能力基线`、`审计 <模块> 的基线`、`同步 <模块> 的基线`

最短心法：

```text
基线 = 当前地图
切片 = 可控变更单元
规划目标 = 长期路线图
同步 = 地形真的变了再更新地图
审计 = 检查地图有没有过期
探查 = 迷路时先看全局
```

### 决策表

| 当前任务 | 推荐做法 |
|---|---|
| 小 bug / 小样式 / 一次性脚本 | 直接做 |
| 准备改复杂已有模块，但不知道现状 | 罗盘基线 |
| 项目很陌生，不知道先管哪个模块 | 罗盘探查 |
| 从基线里挑一个小重构 / 小修复单元 | 罗盘切片 |
| 商量了较大规划方案，需要跨多个切片分步完成 | 罗盘目标 |
| 模糊的新功能想法，需要聊清楚 | Superpowers brainstorming |
| 已有 spec，需要详细实施步骤 | Superpowers writing-plans |
| 改 API contract / 数据模型 / 跨模块行为 | 基线 + Superpowers + 切片 |
| 做完一个切片，且改变基线断言 | 罗盘同步 |
| 不确定基线能不能信 | 罗盘审计 |
| 想看整体健康度 | compass-index / baseline-drift-check |

## 脚本

脚本主要给 AI agent 用，用户不需要天天手动操作。

你也可以用自然语言触发方式，不必记脚本名。

| 脚本 | 用途 | 何时运行 | 自然语言触发方式 |
|---|---|---|---|
| `init-compass.mjs` | 初始化罗盘环境 | 项目第一次接入 | `使用罗盘初始化这个项目` |
| `compass-index.mjs --write` | 刷新仪表盘 | 基线/切片/同步 后 | `刷新罗盘首页` |
| `baseline-freshness.mjs <模块>` | 单模块漂移检查 | 审计时 | `审计 <模块> 的基线` |
| `baseline-drift-check.mjs` | 全局漂移检查 | 问整体健康度或哪些基线还能信时 | `检查哪些基线过期` |
| `baseline-guard.mjs` | 基线同步提醒 | Stop hook 轻提醒；低风险小改静默；提交/发版前用 `--strict` 强检查 | 自动触发，或说 `提交前强检查一下基线同步` |
| `compass-doctor.mjs` | 只读健康检查 | 不改文件；检查布局、模板、legacy v2 兼容入口、旧 hook、旧同步规则 | `检查这个项目的罗盘健康度` |
| `compass-baseline-lint.mjs` | 基线质量检查 | 写完/同步基线后，检查元数据、占位符、核心章节和可测行为契约 | `用罗盘检查这个项目的基线质量` / `用罗盘 lint 一下基线` |
| `compass-new-baseline.mjs` | 创建基线草稿 | 建新模块基线时，自动补元数据占位 | `给 <模块> 建立能力基线` |
| `compass-new-cut.mjs` | 创建切片草稿 | 写新切片时，避免手写模板漏元数据 | `给 <模块> 写一个切片，主题是 <主题>` |
| `compass-new-goal.mjs` | 创建规划目标草稿 | 写新规划目标时，补 goal-id、based-on-baseline 等元数据 | `给 <模块> 创建目标 <目标名>` |
| `compass-survey-stats.mjs` | 探查统计 | 探查前收集文件数、行数、churn、测试和巨石文件 | `用罗盘探查这个项目` |
| `compass-project-rules.mjs` | 补项目规则候选事实 | 初始化/升级后，基于本地文件填充 `AGENTS.md` 的项目规则候选区块 | `罗盘补项目规则` |
| `compass-migrate-legacy.mjs` | 旧布局迁移 | 从 `docs/能力基线` / `docs/superpowers/plans` 迁到 `docs/compass` | `把旧罗盘布局迁移到 v2` |

旧基线结构升级由罗盘医生先诊断。看到“旧版基线结构” warning 后，说 `用罗盘升级旧基线结构`；罗盘会先创建升级切片，确认范围后再改已有基线。
| `compass-upgrade.mjs` | 执行项目规则升级 | 会改目标项目 `AGENTS.md`、`CLAUDE.md`、模板和 workflow；若发现 `workflow.md` / `_template.md` 等 legacy v2 旧入口，会改成指向 `工作流.md` / `_模板.md` 的兼容入口；最后调用 doctor 只读复核 | `升级这个项目的罗盘规则` |
| `codex-thread-export.mjs --analyze-compass` | 导出并分析 Codex 对话 | 只读读取本机 Codex 对话；只写导出目录；用于复盘罗盘噪音和改进点 | `导出这些 Codex 会话并分析罗盘使用情况` |

### 自然语言触发的验收边界

当前自然语言触发由 plugin metadata、SKILL.md 触发说明和脚本 smoke test 共同支撑；它能验收“agent 收到这类话应该调用哪个脚本”和“脚本行为正确”。Codex 外壳本身还没有独立确定性 router，也没有真实 UI 端到端测试，所以不能把它描述成完全脱离 agent prompt 的强制路由。

发版不用记版本号：

```bash
pnpm check          # JSON + 插件结构 + smoke tests
pnpm export:threads -- --out exports/codex-threads/manual <thread-id...>
pnpm export:threads -- --analyze-compass --out exports/codex-threads/manual <thread-id...>
pnpm upgrade:project -- --root /path/to/project
pnpm release        # patch 升版 + commit + tag + push
pnpm release:minor  # minor 升版
pnpm release:major  # major 升版
```

所有脚本都是纯 Node.js，零外部依赖。

## 发布与推送

### 发版流程

发版使用 `release.mjs`，自动完成版本号升级、文件同步、check 校验、commit、tag 和推送。

```bash
pnpm release         # patch 0.2.17 → 0.2.18（默认）
pnpm release:patch   # 同上，显式 patch
pnpm release:minor   # minor 0.2.17 → 0.3.0
pnpm release:major   # major 0.2.17 → 1.0.0
```

`release.mjs` 的执行步骤：

1. **检查工作区**：要求 `git status` 干净，否则拒绝执行
2. **升版号**：更新 `package.json` 的 `version`
3. **同步版本**：将新版本写入 5 个文件：
   - `plugins/compass-workflow/.claude-plugin/plugin.json`
   - `plugins/compass-workflow/.codex-plugin/plugin.json`
   - `.claude-plugin/marketplace.json`
   - `.agents/plugins/marketplace.json`
   - `plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs`（`VERSION` 常量）
4. **运行 check**：执行 `npm run check`，55 项 smoke test 全部通过才继续
5. **提交**：`chore: bump version to X.Y.Z`
6. **打 tag**：`vX.Y.Z`
7. **推送**：`git push origin main --tags`

### 推送失败的恢复

如果第 7 步因网络问题失败（如 GitHub 不可达），本地状态已经是完整的：

```bash
# 确认本地 commit 和 tag
git log --oneline -3
git tag --points-at HEAD

# 网络恢复后手动推送
git push origin main --tags
```

不需要重新运行 `pnpm release`，因为版本号、commit、tag 都已经就绪。

### check 失败的恢复

如果第 4 步 `npm run check` 失败，`release.mjs` 会中断，此时**版本号已经更新但尚未 commit**：

```bash
# 确认当前状态：版本文件已改但无 commit
git diff --stat
git status
```

恢复步骤：

1. **修复 check**：根据失败信息修改对应文件（通常是 `scripts/check.mjs` 中的断言需要适配新内容）
2. **验证修复**：`npm run check` 确认 55 项全部通过
3. **手动完成发版**：版本号已更新，直接走 commit + tag + push：

```bash
git add \
  package.json \
  .claude-plugin/marketplace.json \
  .agents/plugins/marketplace.json \
  plugins/compass-workflow/.claude-plugin/plugin.json \
  plugins/compass-workflow/.codex-plugin/plugin.json \
  plugins/compass-workflow/hooks \
  plugins/compass-workflow/skills/compass-workflow

# 如果 check 修复涉及其他文件（如 scripts/check.mjs），一并暂存
git add scripts/check.mjs  # 示例

git commit -m "chore: bump version to X.Y.Z"
git tag vX.Y.Z
git push origin main --tags
```

不需要重新运行 `pnpm release`，因为版本号已经在第一次运行时更新完毕。

### 手动推送场景

`release.mjs` 的自动推送要求本机已配置 GitHub 访问权限。如果没有配置：

```bash
# 方式一：gh CLI
gh auth login -h github.com
gh auth setup-git

# 方式二：直接设 token
export GH_TOKEN=ghp_xxxxxxxxxxxx

# 方式三：配置 git credential
git config --global credential.helper osxkeychain
```

如果使用 SSH 而不是 HTTPS，需要把 remote 改成 SSH：

```bash
git remote set-url origin git@github.com:starql/compass-workflow.git
```

### 发布后验证

推送成功后，确认远端版本可见：

```bash
# 查看远端 tag
git ls-remote --tags origin | grep v0.2.17

# 在 GitHub 上查看 release 页面
open https://github.com/starql/compass-workflow/releases
```

用户端通过 marketplace 更新插件：

```bash
# Claude Code
claude plugin marketplace update gylc
claude plugin update compass-workflow@gylc

# Grok Build
grok plugin marketplace update gylc
grok plugin update compass-workflow

# Codex
codex plugin marketplace upgrade gylc
codex plugin add compass-workflow@gylc
```

注意：自动更新只更新插件包本身，不会自动改写项目规则。刷新项目 `AGENTS.md`、模板和 workflow 仍需要手动运行 `compass-upgrade.mjs --root <project>` 或说「罗盘升级这个项目」。

## 与 Superpowers 的协作

日常默认只用罗盘 + Superpowers：

| 层 | 解决的问题 | 对应工具 |
|---|---|---|
| 现实层 | 这个模块现在真实是什么？ | 罗盘基线 / 审计 / 同步 |
| 设计/计划层 | 想法怎么聊清楚，实施怎么拆步骤？ | Superpowers brainstorming / spec / writing-plans |
| 切片层 | 这次先做哪个可控变更单元，边界和验收是什么？ | 罗盘切片 |

OpenSpec 不默认启用，只在需要正式 spec governance 时再考虑。

## 三条铁律

1. **基线只写当前实现状态，不写愿望。**
2. **切片只读基线，不提前改基线。**
3. **同步只在改变基线断言时回写；小改可以延迟同步或跳过。**

三条守住，罗盘就不会变成另一堆会过期的 plan。

## 仓库结构（贡献者视角）

```text
plugins/compass-workflow/         # 插件源码与分发包（唯一编辑目标）
  .claude-plugin/plugin.json      # Claude Code plugin 清单
  .codex-plugin/plugin.json       # Codex plugin 清单
  hooks/hooks.json                # Claude Code 插件级 Stop hook
  skills/compass-workflow/        # 插件内 skill
    SKILL.md                      # Skill 定义与触发规则
    agents/openai.yaml            # Codex agent 配置
    references/                   # 长文参考文档
    scripts/                      # 确定性脚本

.claude-plugin/marketplace.json   # Claude Code marketplace 注册
.agents/plugins/marketplace.json  # Codex marketplace 注册
scripts/check.mjs                 # 双端插件零依赖检查
```

Skill 是罗盘引擎，目标仓库里的 `docs/compass/` 才是地图。
