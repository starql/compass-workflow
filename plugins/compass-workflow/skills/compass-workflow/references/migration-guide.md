# 罗盘迁移指南

当目标仓库还没有接入罗盘工作流时，读取本文件。它只描述接入布局、初始化步骤和 legacy 迁移边界；日常基线、切片、同步、审计规则见 `workflow.md`。

## 最小仓库布局

默认 v2 布局：

```text
docs/compass/
  index.md
  workflow.md
  baselines/
    _template.md
  cuts/
    _template.md
    archive/
  surveys/
  audits/
scripts/compass/
  compass-index.mjs
  baseline-freshness.mjs
  baseline-drift-check.mjs
  compass-doctor.mjs
  compass-new-baseline.mjs
  compass-new-cut.mjs
  compass-survey-stats.mjs
  compass-migrate-legacy.mjs
```

legacy 布局，仅用于已有中文路径项目：

```text
docs/能力基线/
  _模板.md
docs/superpowers/plans/
  _模板.md
  archive/
.claude/scripts/
  compass-index.mjs
  baseline-freshness.mjs
  baseline-drift-check.mjs
  compass-doctor.mjs
  compass-new-baseline.mjs
  compass-new-cut.mjs
  compass-survey-stats.mjs
  compass-migrate-legacy.mjs
```

Claude 专属命令文件可以按需放在 `.claude/commands/` 下；Codex 只靠 `AGENTS.md`、本 skill 和脚本也能运作。

## AGENTS.md 片段

给目标项目添加一段简洁的本地规则：

```md
## 罗盘工作流

本项目使用 `docs/compass/baselines/<module>.md` 维护已有非平凡模块的当前实现状态。

- 修改已有模块前，先读它的基线；如果缺失且模块复杂，先建基线。
- 跨多文件、路由、contract 或数据模型的改动，先在 `docs/compass/cuts/` 写切片 plan，并等用户确认后再实施。
- 实施后同步基线，让它反映新的代码状态。
- 基线只记录当前实现状态；切片 plan 只记录意图。
```

## 初始化步骤

在目标仓库根目录运行：

```bash
node /path/to/compass-workflow/scripts/init-compass.mjs
```

如果从插件内调用，脚本路径通常是：

```bash
node <skill-dir>/scripts/init-compass.mjs
```

初始化器会：

1. 创建缺失的目录和模板。
2. 复制 `scripts/compass/` 下的罗盘脚本。
3. 在 `AGENTS.md` 中创建或更新带标记的罗盘规则区块。
4. 默认不改已有 `CLAUDE.md`。
5. 创建面向人类阅读的 `docs/compass/index.md`。
6. 提示下一步选择 `/探查`，或选择第一个 `/基线 <模块>` 目标。

初始化器也会把脚本触发时机写进 `AGENTS.md`，让后续 agent 知道何时刷新首页、检查漂移、创建草稿或运行探查统计。

## 常用选项

- `--force`：覆盖已有罗盘模板和已复制脚本。只能在用户明确同意时使用。
- `--claude-link`：当 `CLAUDE.md` 不存在时，创建一个只包含 `@AGENTS.md` 的最小文件。
- `--legacy-layout`：初始化旧版 `docs/能力基线/` + `docs/superpowers/plans/` + `.claude/scripts/` 布局。仅在目标项目已经采用 legacy 结构时使用。

## legacy 迁移到 v2

若目标项目已有旧布局：

```text
docs/能力基线/
docs/superpowers/plans/
```

优先使用：

```bash
node scripts/compass/compass-migrate-legacy.mjs
```

或从插件内运行：

```bash
node <skill-dir>/scripts/compass-migrate-legacy.mjs --root <project>
```

迁移脚本默认只复制，不删除旧文件：

- `docs/能力基线/*.md` → `docs/compass/baselines/`
- 名称含 `survey`、`选靶`、`探查` 的文件 → `docs/compass/surveys/`
- 名称含 `audit`、`审计` 的文件 → `docs/compass/audits/`
- `docs/superpowers/plans/*.md` → `docs/compass/cuts/`
- `docs/superpowers/plans/archive/*.md` → `docs/compass/cuts/archive/`

迁移后跑：

```bash
node scripts/compass/compass-doctor.mjs
node scripts/compass/compass-index.mjs --write
```

确认无误后，再由用户决定是否手动删除旧目录。不要在迁移脚本或 agent 行为里默认删除 legacy 文件。

## 接入纪律

不要默认为所有模块生成基线。基线是触发式维护：当模块即将被修改，或用户想把某个区域纳入掌控时，才创建或更新对应基线。
