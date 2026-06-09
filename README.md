# Compass Workflow（罗盘工作流）

给 AI 编码长项目使用的项目导航系统——把「当前真相」与「计划意图」分离，让 AI 在长项目里不靠记忆和猜测工作。

## 解决什么问题

长项目失控，往往不是因为没文档，而是因为文档里混了太多东西：以前打算做什么、实际后来做成了什么、哪些功能真的接通了、哪些 plan 已经过期、哪些历史坑不能随便推翻。

时间一长变成：

> 代码是现实，plan 是愿望，文档是历史，AI 记忆是幻觉，人也不确定哪个能信。

罗盘的答案：**把「当前真相」写进仓库。每次改动先看真相，改完再把新真相写回去。**

## 五个命令

| 命令 | 干什么 |
|---|---|
| `/survey [范围]` | 陌生/失控项目广浅探查，产出模块全景和第一基线靶子 |
| `/baseline <模块>` | 建立/更新模块当前真相（以代码为唯一现实） |
| `/cut <模块> [切口]` | 从基线差距/债务挑一刀，写带验收清单的实施 plan |
| `/sync <模块>` | 实施后回写基线并归档 plan——工作流命门 |
| `/audit <模块>` | 只读核对基线断言 vs 代码现实，产出漂移报告 |

一句话区分：

> baseline = 当前地图，cut = 施工方案，sync = 施工后更新地图，audit = 检查地图有没有过期，survey = 迷路时先看全局。

## 安装

罗盘建议全局安装到日常使用的 agent 环境里。项目级采用通过 `init-compass` 按项目决定。

### Claude Code Plugin

```bash
claude plugin marketplace add starql/compass-workflow
claude plugin install compass-workflow@compass-workflow --scope user
```

安装后重启 Claude Code 或新开会话。

更新：

```bash
claude plugin marketplace update compass-workflow
claude plugin update compass-workflow
```

### Codex Plugin

```bash
codex plugin marketplace add starql/compass-workflow --ref main
codex plugin add compass-workflow@compass-workflow
```

安装后重启 Codex 或新开线程。

更新：

```bash
codex plugin marketplace upgrade compass-workflow
codex plugin add compass-workflow@compass-workflow
```

如果这是私有仓库，需要先配置访问权限：

```bash
gh auth login -h github.com
gh auth setup-git
# 或者
export GH_TOKEN=...
```

### Codex Skill 直接安装

```bash
python3 ~/.codex/skills/.system/skill-installer/scripts/install-skill-from-github.py \
  --repo starql/compass-workflow \
  --path skills/compass-workflow
```

### 手动安装

```bash
git clone git@github.com:starql/compass-workflow.git
mkdir -p ~/.codex/skills
rsync -a compass-workflow/skills/compass-workflow/ ~/.codex/skills/compass-workflow/
```

## 初始化项目

在目标项目根目录对 agent 说「使用罗盘初始化这个项目」，或直接运行：

```bash
node ~/.codex/skills/compass-workflow/scripts/init-compass.mjs
```

指定目标路径：

```bash
node ~/.codex/skills/compass-workflow/scripts/init-compass.mjs --root /path/to/project
```

选项：

- `--force`：覆盖已有罗盘模板/脚本
- `--claude-link`：创建 `CLAUDE.md` 并写入 `@AGENTS.md` 引用
- `--legacy-layout`：使用旧版 `docs/能力基线/` + `docs/superpowers/plans/` 布局
- `--with-hooks`：安装 baseline-guard hook（Stop 事件兜底检测漂移）

初始化后不要立刻给所有模块建基线——要动哪个复杂模块，才给哪个模块建基线。项目陌生或已失控，先做 `/survey`。

## 核心概念

### baseline 和 plan 的区别

| | baseline（能力基线） | plan / cut（切口计划） |
|---|---|---|
| 记录什么 | 模块现在真实是什么 | 这次准备改什么 |
| 类比 | 当前地图 | 施工方案 |
| 能不能过期 | 不能，必须保持新鲜 | 进行中推进，完成后归档 |
| 谁写 | 以代码为唯一现实 | 以基线差距为候选菜单 |

baseline 最重要的规则：**只写当前真相，不写「想变成什么样」**。

### 活文档 vs 历史快照

| 目录 | 性质 | 过期是否正常 |
|---|---|---|
| `baselines/` | 活真相 | ❌ 过期是问题 |
| `cuts/` | 进行中意图 | 应推进或归档 |
| `cuts/archive/` | 历史意图 | ✅ 允许过期 |
| `surveys/` | 日期快照 | ✅ 允许过期 |
| `audits/` | 日期验证快照 | ✅ 允许过期 |

## 核心循环

完整流程：

```text
survey 选靶
  ↓
baseline 建当前真相
  ↓
cut 选一刀并写计划
  ↓
implement 实施
  ↓
sync 回写真相
  ↓
audit 需要时体检
```

日常熟悉项目通常只需：

```text
读 baseline → cut → implement → sync
```

小 bug、小样式、一次性脚本，不需要上罗盘。

## 初始化后的目录结构

默认 v2 布局：

```text
docs/compass/
├── index.md                 # 用户查看入口，罗盘仪表盘
├── workflow.md              # 本项目内的罗盘说明
├── baselines/               # 当前真相，不能随便过期
│   └── _template.md
├── cuts/                    # 进行中的切口计划
│   ├── _template.md
│   └── archive/             # 已完成切口
├── surveys/                 # 选靶图，日期快照
└── audits/                  # 审计报告，日期快照

scripts/compass/
├── compass-index.mjs        # 刷新 index.md
├── baseline-freshness.mjs   # 查一个模块是否漂移
└── baseline-drift-check.mjs # 查所有模块是否漂移
```

初始化还会创建或更新 `AGENTS.md`，写入项目级罗盘规则，让后续 agent 知道这个项目采用了罗盘。

## 日常使用

### 场景 A：准备改一个已有复杂模块

```
用罗盘给图片生成建 baseline
```

AI 读代码和历史文档 → 写 `docs/compass/baselines/图片生成.md` → 刷新 index → 高亮关键差距。

```
用罗盘 cut 图片生成，切口是接通真图预览
```

AI 只读 baseline → 列候选切口 → 写 cut plan → 等你确认范围。

实施完成后：

```
/sync 图片生成
```

AI 更新 baseline、归档 cut、刷新 index。

### 场景 B：不确定哪些 baseline 还能信

```
用罗盘检查整体健康度
```

AI 跑 `node scripts/compass/baseline-drift-check.mjs`，告诉你哪些 fresh、哪些 drift。

### 场景 C：只修一个按钮样式

这种不用罗盘。直接改。

### 决策表

| 当前任务 | 推荐做法 |
|---|---|
| 小 bug / 小样式 / 一次性脚本 | 直接做 |
| 准备改复杂已有模块，但不知道现状 | 罗盘 baseline |
| 项目很陌生，不知道第一刀打哪 | 罗盘 survey |
| 从 baseline 里挑一个小重构 / 小修复切口 | 罗盘 cut |
| 模糊的新功能想法，需要聊清楚 | Superpowers brainstorming |
| 已有 spec，需要详细实施步骤 | Superpowers writing-plans |
| 改 API contract / 数据模型 / 跨模块行为 | baseline + Superpowers + cut |
| 做完一刀，代码现实变了 | 罗盘 sync |
| 不确定 baseline 能不能信 | 罗盘 audit |
| 想看整体健康度 | compass-index / baseline-drift-check |

## 脚本

脚本主要给 AI agent 用，用户不需要天天手动操作。

| 脚本 | 用途 | 何时运行 |
|---|---|---|
| `init-compass.mjs` | 初始化罗盘环境 | 项目第一次接入 |
| `compass-index.mjs --write` | 刷新仪表盘 | baseline/cut/sync 后 |
| `baseline-freshness.mjs <模块>` | 单模块漂移检查 | audit 时 |
| `baseline-drift-check.mjs` | 全局漂移检查 | 问整体健康度时 |
| `baseline-guard.mjs` | Stop hook 兜底 | 对话收尾自动触发 |

所有脚本都是纯 Node.js，零外部依赖。

## 与 Superpowers 的协作

日常默认只用罗盘 + Superpowers：

| 层 | 解决的问题 | 对应工具 |
|---|---|---|
| 现实层 | 这个模块现在真实是什么？ | 罗盘 baseline / audit / sync |
| 设计/计划层 | 想法怎么聊清楚，实施怎么拆步骤？ | Superpowers brainstorming / spec / writing-plans |
| 切口层 | 这次先做哪一刀，边界和验收是什么？ | 罗盘 cut |

OpenSpec 不默认启用，只在需要正式 spec governance 时再考虑。

## 三条铁律

1. **Baseline 只写当前真相，不写愿望。**
2. **Cut 只读 baseline，不提前改真相。**
3. **Sync 把改完后的现实写回 baseline。**

三条守住，罗盘就不会变成另一堆会过期的 plan。

## 仓库结构（贡献者视角）

```text
skills/compass-workflow/          # Skill 规范源码（主编辑目标）
  SKILL.md                        # Skill 定义与触发规则
  agents/openai.yaml              # Codex agent 配置
  references/                     # 长文参考文档
    introduction.md               # 入门指南（即本文档来源）
    workflow.md                   # 工作流参考
    templates.md                  # 模板参考
    migration-guide.md            # 新仓库接入指南（英文）
  scripts/                        # 确定性脚本

plugins/compass-workflow/         # Plugin 分发层
  .claude-plugin/plugin.json      # Claude Code plugin 清单
  .codex-plugin/plugin.json       # Codex plugin 清单
  skills/compass-workflow/        # 从 skills/ 同步的副本（修改 skills/ 后需同步）

.claude-plugin/marketplace.json   # Claude Code marketplace 注册
.agents/plugins/marketplace.json  # Codex marketplace 注册
```

Skill 是罗盘引擎，目标仓库里的 `docs/compass/` 才是地图。
