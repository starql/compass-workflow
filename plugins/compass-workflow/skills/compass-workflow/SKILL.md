---
name: compass-workflow
description: 当用户提到罗盘、罗盘接入、罗盘开工、罗盘收工、对话分析、compass workflow、能力基线、baseline、切片、slice、cut、sync、survey、audit、基线质量、baseline lint、可审计，或要初始化、维护、审计长期 AI 编码项目的模块实现状态时使用。
metadata:
  short-description: 为长期 AI 编码项目维护模块状态与变更切片
---

# 罗盘工作流

罗盘用于长期 AI 编码项目：把「当前实现状态」和「计划意图」分开，让 agent 先确认代码状态，再划出一个边界清晰、可验证、能收口的变更切片，最后把实现后的状态同步回仓库。

核心分层：

- **基线**：模块当前实现状态，代码是唯一依据。
- **切片**：一次从复杂模块中划出的可控变更单元，只记录范围、非范围、实施步骤和验收。
- **切片审阅**：切片 plan 生成后，自动启动轻量审阅子代理交叉验证基线和项目文档，阻塞实施直到通过。
- **实施审阅**：代码改动完成后，自动启动轻量审阅子代理对照切片 plan 做合规检查，阻塞同步直到通过。
- **同步**：当实现改变基线断言时回写基线并归档切片 plan；小改可跳过或延迟同步。
- **审计**：只读核对基线与代码是否一致。
- **探查**：项目陌生或失控时，先做模块扫描。

默认执行原则：先想清楚再动手；先定边界；只改必要部分；优先简单方案；优先最小相关验证。若不确定，先读基线、探查或向用户确认，不靠猜；范围外问题登记为后续切片；全量测试/构建只在用户要求、提交/发版前或影响全局契约时运行，重复全量验证需说明原因。

外部服务发布前要做非敏感形状校验：COS/OSS/S3、支付、短信、登录等场景不能只看配置存在；应检查 key/token 的前缀、长度、占位符和引号等形状，不打印密钥，并说明是仅本地预检还是已经实际连通/实际发布。

工作区干净不等于提交边界干净：commit 前如果存在多主题未提交改动，先按文件和主题列出将提交内容；包含非本轮任务内容时，先确认一起提交还是拆分提交。

语义化入口：用户说“罗盘接入”时处理初始化、升级、doctor 体检；说”罗盘开工”时先跑 index 拿快照、定向读目标基线，若发现 active cut 先给推荐继续项，条件执行探查、建基线或切片；说“罗盘收工”时先看 diff，改变基线断言才同步，小改可跳过，同步判断和最小相关验证完成后，若改动属于本轮单一主题且提交边界清楚，自动 commit；若存在多主题、非本轮改动、验证失败或同步未完成，先汇报并等待确认；说“用罗盘升级旧基线结构”时先创建旧基线升级切片，确认后再改已有基线；说“对话分析”时独立运行 Codex 会话导出和罗盘使用分析。保留旧自然语言触发，不要求用户改说法。

罗盘只管理目标仓库内的当前方案、基线和切片；不默认检索、迁移或归档仓库外的历史草稿。

## 启动检查

触发本 skill 后，只检测目标仓库的罗盘文件布局，不要逐个读 `baselines/` 和 `cuts/` 全文：

- `AGENTS.md`、`docs/compass/index.md`、`docs/compass/baselines/`、`docs/compass/cuts/`
- legacy：`docs/能力基线/`、`.claude/commands/{survey,baseline,cut,sync,audit}.md`

### 罗盘开工读取路径

说"罗盘开工"时按三步定向读取，条件执行探查、建基线或切片，避免全局扫描又漏掉 active cut：

1. **拿全局快照**：跑 `node <skill-dir>/scripts/compass-index.mjs`（不带 `--write`，只输出 stdout）。一次拿到模块清单、各基线 drift、所有 active cut 的 `Current`/`Next`。这是开工唯一的全局读取，不要再去逐个读 `baselines/` 或 `cuts/` 全文。
2. **定位并读目标基线**：从用户消息确认这次要改哪个模块，只读那一个基线全文。没有可信基线且马上要改非平凡模块时，才走"基线"动作新建。
3. **给推荐继续项**：若快照显示目标模块有 active cut，读它的 `Current`/`Next`，按最近更新、状态和当前目标给一个推荐继续项，说明可改选其他任务，不要只要求用户重新指定。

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

## 核心动作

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

旧基线结构升级也必须先走切片。若罗盘医生提示”旧版基线结构”，且用户确认”用罗盘升级旧基线结构”，先创建升级切片；详细边界见 `references/workflow.md`。

### 切片审阅

切片 plan 写完后、等用户确认范围之前，自动启动审阅子代理做交叉验证。审阅通过后才提交给用户确认。

**自动触发流程：**

1. 切片 plan 写入 `docs/compass/cuts/` 后，使用 Agent 工具启动审阅子代理：
   - `subagent_type`: `”general-purpose”`
   - `model`: `”haiku”`
   - `description`: `”审阅切片 plan：<切片文件名>”`
2. 审阅子代理读取切片 plan 全文、对应基线文件、项目 AGENTS.md 和 SKILL.md
3. 审阅子代理逐条检查以下五个维度
4. 审阅子代理将报告写入 `docs/compass/cuts/<切片文件名>-review.md`
5. 主 agent 读取审阅报告，若存在 ❌ 则修复后重新审阅，若 ⚠️ 超过 3 条则升级 Pro 重审

**审阅清单：**

审阅子代理逐条检查以下维度：

1. **基线一致性**：plan 中的前提假设是否与基线记录的事实一致？引用的技术节点、数据模型、依赖边界是否存在且描述准确？
2. **文档交叉验证**：plan 中的硬编码值、映射规则是否与项目文档（AGENTS.md、SKILL.md、相关 spec）一致？
3. **范围边界**：做/不做是否清晰无歧义？是否遗漏了用户在对话中明确提过的约束？
4. **任务可执行性**：任务拆分是否有明确的文件路径和行号？验收条件是否可测？
5. **风险识别**：是否存在已知的系统性风险（如正则解析 HTML、惰性匹配的标签嵌套问题）未被 plan 考虑？

审阅报告格式：

```markdown
# 切片审阅：<切片文件名>

**审阅日期**：<YYYY-MM-DD>
**审阅模型**：Haiku

## 审阅结果

| # | 维度 | 结果 | 说明 |
|---|------|------|------|
| 1 | 基线一致性 | ✅/⚠️/❌ | <具体证据> |
| 2 | 文档交叉验证 | ✅/⚠️/❌ | <具体证据> |
| 3 | 范围边界 | ✅/⚠️/❌ | <具体证据> |
| 4 | 任务可执行性 | ✅/⚠️/❌ | <具体证据> |
| 5 | 风险识别 | ✅/⚠️/❌ | <具体证据> |

## 总结

- ✅ 通过：<N> 项
- ⚠️ 存疑：<N> 项
- ❌ 不通过：<N> 项

<若存在 ❌，说明阻塞原因和修复建议>
<若 ⚠️ 超过 3 条，建议升级 Pro 重审>
```

**模型升级条件：**

- 对应基线标注”改动风险高”时，直接使用 Pro 模型审阅
- ⚠️ 超过 3 条时，升级到 Pro 模型重审
- 升级重审时 `model` 参数改为当前会话模型（不指定 model 即继承主 agent 模型）

**阻塞规则：** 存在 ❌ 项时，必须修复 plan 后重新审阅，不得跳过进入实施阶段。

### 实施切片

用户确认 plan 后再动代码。只做 plan 范围内的事，按项目测试和提交规则验证。发现范围外问题，记录为后续切片，不顺手扩大。

代码改动完成后、同步之前，自动触发实施审阅（详见下方"实施审阅"节）。

### 实施审阅

代码改动完成后、同步之前，自动启动审阅子代理做合规检查。审阅通过后才进入同步阶段。

**自动触发流程：**

1. 代码改动完成后（commit 前或 commit 后），使用 Agent 工具启动审阅子代理：
   - `subagent_type`: `"general-purpose"`
   - `model`: `"haiku"`
   - `description`: `"审阅实施结果：<切片文件名>"`
2. 审阅子代理读取切片 plan 全文和 `git diff`（或最近 commit 的 diff）
3. 审阅子代理逐条检查以下五个维度
4. 审阅子代理将报告写入 `docs/compass/cuts/<切片文件名>-impl-review.md`
5. 主 agent 读取合规报告，若存在 ❌ 则修复代码后重新审阅，若 ⚠️ 超过 3 条则升级 Pro 重审

**审阅清单：**

审阅子代理逐条检查以下维度：

1. **范围合规**：git diff 是否只在 plan 声明的范围内？有没有做 plan 标记"不做"的事？有没有跨模块改动未在 plan 中说明？
2. **任务完成度**：plan 中每个 checkbox 是否都有对应的代码变更？未完成的 checkbox 是否有合理解释？
3. **验收覆盖**：每个验收条件（当 X → 应 Y）是否被实际代码路径覆盖？有没有验收条件被遗漏？
4. **回归风险**：变更是否可能影响 plan 范围外的模块？是否引入了新的硬编码、全局状态或隐式耦合？
5. **代码质量信号**：是否存在明显的正则陷阱（惰性匹配、引号内特殊字符）、遗漏的空值处理、未过滤的边界条件？

合规报告格式：

```markdown
# 实施审阅：<切片文件名>

**审阅日期**：<YYYY-MM-DD>
**审阅模型**：Haiku
**审阅范围**：<commit hash 或 diff 范围>

## 审阅结果

| # | 维度 | 结果 | 说明 |
|---|------|------|------|
| 1 | 范围合规 | ✅/⚠️/❌ | <具体证据，附 file:line> |
| 2 | 任务完成度 | ✅/⚠️/❌ | <逐条对照 checkbox> |
| 3 | 验收覆盖 | ✅/⚠️/❌ | <逐条对照验收条件> |
| 4 | 回归风险 | ✅/⚠️/❌ | <具体证据> |
| 5 | 代码质量信号 | ✅/⚠️/❌ | <具体证据> |

## 总结

- ✅ 通过：<N> 项
- ⚠️ 存疑：<N> 项
- ❌ 不通过：<N> 项

<若存在 ❌，说明阻塞原因和修复建议>
<若 ⚠️ 超过 3 条，建议升级 Pro 重审>
```

**模型升级条件：** 同切片审阅。

**阻塞规则：** 存在 ❌ 项时，必须修复代码后重新审阅，不得跳过进入同步阶段。

### 同步

实施审阅通过后，判断本次变更是否改变基线断言。改变模块职责、接口 contract、数据模型、路由、权限、持久化、跨模块行为、核心流程，或完成一个切片时，必须把当前代码状态写回基线，并归档对应切片 plan 和审阅报告。小 bug、小样式、文案、日志、测试补充、局部防御性修复或纯机械改名，若没有改变基线记录的行为/结构/维护判断，可以不立即同步；需要保留痕迹时，标记为延迟同步，等切片完成、当天收尾或提交/发版前批量处理。罗盘收工会在同步判断和最小相关验证后自动 commit：只有当前改动是本轮单一主题且提交边界清楚时才提交；多主题、非本轮改动、验证失败或同步未完成时，先列出文件和原因，等待用户确认。若没有剩余改动，汇报无需提交。

同步时：

- **先读基线全文**，确知现有行为契约、实现状态、数据模型、技术债各节内容。
- 对照本次 diff 和切片 plan，逐节增量更新，不要覆盖无关内容。
- 更新 `verified-at` 和 `code-anchor`。
- 将切片 plan 及两份审阅报告（`-review.md`、`-impl-review.md`）移到 `docs/compass/cuts/archive/`。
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

`init-compass.mjs` / `compass-upgrade.mjs` 会维护 `AGENTS.md` 的 `compass-agent-workflow` 标准区块，名称是“罗盘自动调用流程”，只写语义入口、任务分级、罗盘边界、sync 判断、收工自动 commit 和 `sync 状态 / commit 状态 / 后续动作` 收尾汇报；项目事实规则留在其他章节。
若缺少 `## 项目规则`，初始化和升级会追加通用骨架且不覆盖已有项目规则；骨架含项目概览、常用命令、验证策略、外部服务与密钥、模块与基线映射、业务术语、禁止事项、提交与工作区；用户说“罗盘补项目规则”时运行 `compass-project-rules.mjs`，根据 `package.json`、README、罗盘首页和 baselines 生成标注 `已验证`、`推断`、`待确认` 的候选事实，只更新自动候选区块。
- 接入/升级：`init-compass.mjs`、`compass-upgrade.mjs`、`compass-doctor.mjs`、`compass-project-rules.mjs`；处理 legacy v2 兼容入口和项目事实候选补全。
- 开工：`compass-index.mjs`（拿全局快照）、`compass-survey-stats.mjs`、`compass-new-baseline.mjs`、`compass-new-cut.mjs`。
- 收工：`baseline-freshness.mjs`、`baseline-drift-check.mjs`、`baseline-guard.mjs --strict`、`compass-baseline-lint.mjs`、`compass-index.mjs --write`。
- 迁移/分析：`compass-migrate-legacy.mjs`、`codex-thread-export.mjs --analyze-compass`。后者只读读取 Codex thread，写入导出目录，属于独立对话分析入口。

升级罗盘后建议新开会话；若旧会话仍显示旧版本、旧规则或旧缓存路径，再重启 Codex。若技能加载路径失效但有其他可用罗盘技能，不要暴露内部缓存路径；对用户说“已使用本地可用的罗盘能力继续处理，如需确认版本可执行罗盘升级或 doctor”。

自动更新 Compass 插件只更新插件包本身，不会自动改写项目规则；刷新项目 `AGENTS.md`、模板和 workflow 仍需运行 `compass-upgrade.mjs --root <project>` 或自然语言触发“罗盘升级这个项目”。

自然语言触发：用户说”检查基线质量 / 用罗盘 lint 一下基线 / 看看基线是否可审计”时跑 `compass-baseline-lint.mjs`；说”检查罗盘健康度”时跑 `compass-doctor.mjs`；说”哪些基线过期 / 哪些基线还能信”时跑 `baseline-drift-check.mjs`；说”提交/发版前强检查基线同步”时跑 `baseline-guard.mjs --strict`；说”升级罗盘/更新项目规则”时跑 `compass-upgrade.mjs`；说“用罗盘升级旧基线结构”时先用 `compass-new-cut.mjs` 创建旧基线升级切片，等用户确认后再改已有基线；说”罗盘补项目规则 / 根据当前项目补 AGENTS.md 项目事实”时跑 `compass-project-rules.mjs`；说”导出/拉取 Codex 对话并分析罗盘使用”时跑 `codex-thread-export.mjs --analyze-compass`。这层依赖 skill / agent prompt 遵守，没有独立确定性 router。

## Hook

插件提供 Claude Code Stop hook：`hooks/hooks.json` 调用 `baseline-guard.mjs`，在对话收尾时轻提醒“源码改了但基线没同步”。同一工作区同一批模块会降频，避免重复打扰。

注意：

- hook 是提醒，不是强制拦截；提交/发版前强检查使用 `baseline-guard.mjs --strict`。
- hook 不自动执行罗盘同步。
- hook 不修改代码或文档。
- Codex 当前主要使用 skill 和脚本，不依赖这个 Stop hook。
- 旧项目级 `.claude/hooks/baseline-guard.mjs` 可删除，避免重复提醒。
- 日常小改不因 hook 提醒而强制回写；提交/发版前再用 `baseline-guard.mjs --strict` 确认是否存在必须同步的真实漂移。每次罗盘收工说明：`sync 状态：已完成 / 不需要 / 需要后续处理`、`commit 状态：已提交 / 无需提交 / 需要确认`、理由和后续动作。

## References

- `references/workflow.md`：完整方法论、基线有效性、生命周期、提交规则；`references/templates.md`：首页、基线、切片模板；`references/migration-guide.md`：目标项目接入和 legacy 布局迁移。
- 用户想了解插件本身或入门教程时，读仓库根目录 `README.md`，不要从 skill references 读取长篇介绍。
