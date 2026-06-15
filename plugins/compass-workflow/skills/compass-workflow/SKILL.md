---
name: compass-workflow
description: 当用户提到罗盘、compass workflow、能力基线、baseline、切片、slice、cut、sync、survey、audit、基线质量、baseline lint、可审计，或要初始化、维护、审计长期 AI 编码项目的模块实现状态时使用。
metadata:
  short-description: 为长期 AI 编码项目维护模块状态与变更切片
---

# 罗盘工作流

罗盘用于长期 AI 编码项目：把「当前实现状态」和「计划意图」分开，让 agent 先确认代码状态，再划出一个边界清晰、可验证、能收口的变更切片，最后把实现后的状态同步回仓库。

核心分层：

- **基线**：模块当前实现状态，代码是唯一依据。
- **切片**：一次从复杂模块中划出的可控变更单元，只记录范围、非范围、实施步骤和验收。
- **同步**：当实现改变基线断言时回写基线并归档切片 plan；小改可跳过或延迟同步。
- **审计**：只读核对基线与代码是否一致。
- **探查**：项目陌生或失控时，先做模块扫描。

默认执行原则：先想清楚再动手；先定边界；只改必要部分；优先简单方案；优先最小相关验证。若不确定，先读基线、探查或向用户确认，不靠猜；范围外问题登记为后续切片；全量测试/构建只在用户要求、提交/发版前或影响全局契约时运行，重复全量验证需说明原因。

## 启动检查

触发本 skill 后，先查看目标仓库是否已有罗盘文件：

- `AGENTS.md`、`docs/compass/index.md`、`docs/compass/baselines/`、`docs/compass/cuts/`
- legacy：`docs/能力基线/`、`.claude/commands/{survey,baseline,cut,sync,audit}.md`

同时扫描 `~/.claude/plans/`、`~/.codex/plans/`（全局）和项目内 `.claude/plans/`、`.codex/plans/`（项目级）中的外部方案：`node <skill-dir>/scripts/compass-scan-plans.mjs`。发现相关方案后提醒用户：不在罗盘管理中，可用 `compass-import-plan.mjs` 迁移。

若项目已有本地规则或命令，优先遵守项目文件。若本 skill 与 `AGENTS.md` 冲突，以目标项目的 `AGENTS.md` 为准。

## 何时使用

使用罗盘：

- 接手陌生或已经失控的项目。
- 准备修改已有复杂模块，但不确定当前实现行为。
- 变更跨文件、数据模型、接口 contract、路由、权限、持久化或跨模块行为。
- 用户询问 baseline、切片、slice、cut、sync、survey、audit、文档漂移、基线是否过期、基线质量、baseline lint、基线是否可审计。

不要使用罗盘：

- 小 bug、小样式、一次性脚本、纯机械改名。
- 用户明确要求直接改，且变更范围很小。
- 仓库没有长期维护价值。

## 五个动作

### 探查

陌生或维护风险高的项目第 0 步。只做广浅扫描，产出模块扫描报告和第一份基线建议。不要建基线，不写实施方案。

**硬约束：对已有基线的模块，必须先读基线文件的元数据（`verified-at`、`code-anchor`、关键行为描述），对齐已知真相后再判断差距和风险。** 禁止对已有基线的模块凭目录扫描或记忆做优先级判断——这会产出过时建议，误导后续决策。

输出建议：

- 模块名
- 一句话职责
- 主目录/入口
- 维护风险信号
- 可理解性风险
- 建议优先级

需要细节时读 `references/workflow.md`。

需要客观统计时优先跑：

```bash
node <skill-dir>/scripts/compass-survey-stats.mjs
```

### 基线

为模块建立或更新当前实现状态。以代码为依据，历史 plan/spec 只当意图参考。

更新已有基线时，先读基线全文了解现有分析（行为契约、历史决策、技术债），再对照代码做增量更新，保留仍然有效的判断。

必须写入元数据：

- `baseline-id`
- `baseline-paths`
- `verified-at`
- `code-anchor`

基线正文按目标项目 `docs/compass/baselines/_模板.md`。模板缺失时读 `references/templates.md`。

优先用脚本创建草稿：

```bash
node <skill-dir>/scripts/compass-new-baseline.mjs --module <模块> --paths <源码路径>
```

交付时只高亮关键差距和需要用户判断的问题，不要顺手写重构 plan。

### 切片

从基线差距或技术债里划出一个变更切片，写实施 plan。切片动作只能读基线，不能修改基线。

用户可自然语言触发，例如 `给支付模块写一个退款状态同步的切片`。旧说法 `切口` / `cut` 仍作为兼容别名理解。

优先用脚本创建草稿：

```bash
node <skill-dir>/scripts/compass-new-cut.mjs --module <模块> --topic <主题>
```

plan 必须包含：

- 顶部 `<!-- baseline-module: <模块> -->`
- 做什么 / 不做什么
- 技术方案
- 任务拆分
- 进度
- 验收清单
- 最终阶段：回写基线

写完后等用户确认范围，再实施。

### 实施切片

用户确认 plan 后再动代码。只做 plan 范围内的事，按项目测试和提交规则验证。发现范围外问题，记录为后续切片，不顺手扩大。

### 同步

实现后先判断本次变更是否改变基线断言。改变模块职责、接口 contract、数据模型、路由、权限、持久化、跨模块行为、核心流程，或完成一个切片时，必须把当前代码状态写回基线，并归档对应切片 plan。小 bug、小样式、文案、日志、测试补充、局部防御性修复或纯机械改名，若没有改变基线记录的行为/结构/维护判断，可以不立即同步；需要保留痕迹时，标记为延迟同步，等切片完成、当天收尾或提交/发版前批量处理。

同步时：

- **先读基线全文**，确知现有行为契约、实现状态、数据模型、技术债各节内容。
- 对照本次 diff 和切片 plan，逐节增量更新，不要覆盖无关内容。
- 更新 `verified-at` 和 `code-anchor`。
- 将切片 plan 移到 `docs/compass/cuts/archive/`。
- 跑 `node <skill-dir>/scripts/compass-index.mjs --write`。

若有代码 commit，`code-anchor` 指向代码 commit，不是文档 sync commit。

### 审计

只读核对基线断言和代码状态。不要改代码，不要改基线。

审计时先跑：

```bash
node <skill-dir>/scripts/baseline-freshness.mjs <模块>
```

全局健康度用：

```bash
node <skill-dir>/scripts/baseline-drift-check.mjs
```

输出每条断言的状态：一致、存疑、不一致，并附代码证据。

## 脚本

所有脚本位于本 SKILL.md 所在目录的 `scripts/` 子目录下。下文 `<skill-dir>` 均指此目录。

`init-compass.mjs` / `compass-upgrade.mjs` 会维护 `AGENTS.md` 的 `compass-agent-workflow` 标准区块，名称是“罗盘自动调用流程”，只写任务分级、罗盘边界、sync 判断和 `sync 状态 / 后续动作` 收尾汇报；项目事实规则留在其他章节。
- `init-compass.mjs`：初始化目标项目罗盘目录和模板。
- `compass-index.mjs`：刷新 `docs/compass/index.md`。
- `baseline-freshness.mjs`：检查单个模块基线是否过期。
- `baseline-drift-check.mjs`：检查所有基线与代码是否存在漂移。
- `baseline-guard.mjs`：Stop hook 轻提醒，低风险小改静默；`--strict` 用于提交/发版前强检查。
- `compass-doctor.mjs`：只读检查罗盘布局、模板、元数据、legacy v2 兼容入口、旧 hook 和旧同步规则。
- `compass-baseline-lint.mjs`：检查基线是否足够具体、可审计；不判断业务内容真假。
- `compass-new-baseline.mjs`：创建带必需元数据的基线草稿。
- `compass-new-cut.mjs`：创建带 `baseline-module` 标记的切片草稿。
- `compass-survey-stats.mjs`：为 `/探查` 输出文件规模、测试分布、churn 和大文件等客观信号。
- `compass-migrate-legacy.mjs`：把 legacy `docs/能力基线` / `docs/superpowers/plans` 复制迁移到 v2 `docs/compass`。
- `compass-scan-plans.mjs`：扫描 `~/.claude/plans/` 和 `~/.codex/plans/`，发现可能与当前项目相关的外部方案。
- `compass-import-plan.mjs`：将外部方案导入 `docs/compass/cuts/`，添加 `baseline-module` 标记，原文件不动。
- `compass-upgrade.mjs`：会修改目标项目规则文件和模板；发现 legacy v2 `workflow.md` / `_template.md` 时改成指向 `工作流.md` / `_模板.md` 的兼容入口；最后调用 doctor 只读复核。
- `codex-thread-export.mjs`：只读读取 Codex thread，写入导出目录；加 `--analyze-compass` 生成罗盘使用分析。

自然语言触发：用户说”检查基线质量 / 用罗盘 lint 一下基线 / 看看基线是否可审计”时跑 `compass-baseline-lint.mjs`；说”检查罗盘健康度”时跑 `compass-doctor.mjs`；说”哪些基线过期 / 哪些基线还能信”时跑 `baseline-drift-check.mjs`；说”提交/发版前强检查基线同步”时跑 `baseline-guard.mjs --strict`；说”有没有其他方案 / 扫描外部方案 / 有没有之前写的 plan”时跑 `compass-scan-plans.mjs`；说”升级罗盘/更新项目规则”时跑 `compass-upgrade.mjs`；说”导出/拉取 Codex 对话并分析罗盘使用”时跑 `codex-thread-export.mjs --analyze-compass`。这层依赖 skill / agent prompt 遵守，没有独立确定性 router。

## Hook

插件提供 Claude Code Stop hook：`hooks/hooks.json` 调用 `baseline-guard.mjs`，在对话收尾时轻提醒“源码改了但基线没同步”。同一工作区同一批模块会降频，避免重复打扰。

注意：

- hook 是提醒，不是强制拦截；提交/发版前强检查使用 `baseline-guard.mjs --strict`。
- hook 不自动执行 `/同步`。
- hook 不修改代码或文档。
- Codex 当前主要使用 skill 和脚本，不依赖这个 Stop hook。
- 旧项目级 `.claude/hooks/baseline-guard.mjs` 可删除，避免重复提醒。
- 日常小改不因 hook 提醒而强制回写；提交/发版前再用 `baseline-guard.mjs --strict` 确认是否存在必须同步的真实漂移。

## References

- `references/workflow.md`：完整方法论、基线有效性、生命周期、提交规则。
- `references/templates.md`：首页、基线、切片模板。
- `references/migration-guide.md`：目标项目接入和 legacy 布局迁移。

用户想了解插件本身或入门教程时，读仓库根目录 `README.md`，不要从 skill references 读取长篇介绍。
