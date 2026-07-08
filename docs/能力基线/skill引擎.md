# Skill 引擎 能力基线

<!-- baseline-id: skill-engine -->
<!-- baseline-paths: plugins/compass-workflow/skills/compass-workflow/SKILL.md, plugins/compass-workflow/skills/compass-workflow/references, plugins/compass-workflow/skills/compass-workflow/agents -->
<!-- verified-at: 2026-07-08 -->
<!-- code-anchor: 2b7a898 -->

> 这份文档记录「Skill 引擎」当前实现事实，不记录计划、愿望或本轮进度。
> 只有当本模块的能力、行为契约、数据模型、依赖边界或关键维护判断改变基线断言时，才需要同步更新本文件。
> 小 bug、小样式、文案或测试补充可延迟同步或跳过。
>
> 最后核对：2026-07-08 @ commit 2b7a898

---

## 模块定位

Compass 工作流的 AI agent 行为定义层。SKILL.md 是 agent 执行的唯一入口（343 行），references/ 提供长文参考（workflow 方法论、templates 模板、migration-guide 迁移指南），agents/ 提供 Codex agent 配置。本模块定义「agent 在什么情况下应该做什么」，不实现确定性逻辑（由脚本系统承担）。

## 一、对外能力

**语义化入口（自然语言触发，5 个）：**

| 入口 | 触发词 | 核心行为 |
|---|---|---|
| 罗盘接入 | 罗盘接入 | 检测项目状态 → 健康汇报 / 缺失初始化 / 旧规则升级 → doctor 体检 |
| 罗盘开工 | 罗盘开工 | 跑 index 快照 → 定向读目标基线 → active cut 给推荐继续项 → 条件探查/建基线/切片 |
| 罗盘收工 | 罗盘收工 | 看 diff → 判断是否改变基线断言 → 最小验证 → 边界清楚自动 commit |
| 旧基线升级 | 用罗盘升级旧基线结构 | 先创建升级切片 → 确认后改已有基线 |
| 对话分析 | 对话分析 | 独立导出 Codex 会话 + 罗盘使用分析 |

**核心动作（8 个）：**

| 动作 | 职责 | 读写 |
|---|---|---|
| 探查 | 陌生/高风险项目广浅扫描，产出模块报告和第一份基线建议 | 只读 |
| 基线 | 以代码为依据建立/更新模块当前实现状态 | 写基线 |
| 切片 | 从基线差距划出可控变更单元，写带 do/not-do + 验收的 plan | 写切片 |
| 切片审阅 | 切片 plan 后自动 Haiku 子代理 5 维度交叉验证，❌ 阻塞实施 | 读 plan+基线 |
| 实施切片 | 按确认 plan 改代码，范围外问题登记为后续切片 | 写代码 |
| 实施审阅 | 代码完成后自动 Haiku 子代理 5 维度合规检查，❌ 阻塞同步 | 读 plan+diff |
| 同步 | 改变基线断言时回写基线 + 归档切片和审阅报告；小改跳过 | 写基线+归档 |
| 审计 | 只读核对基线断言 vs 代码状态，逐条标 ✅/⚠️/❌ | 只读 |

**自然语言触发脚本（不依赖 LLM 判断的确定性操作）：**
- 检查基线质量 → `compass-baseline-lint.mjs`
- 检查罗盘健康度 → `compass-doctor.mjs`
- 哪些基线过期 → `baseline-drift-check.mjs`
- 提交/发版前强检查 → `baseline-guard.mjs --strict`
- 升级罗盘/更新项目规则 → `compass-upgrade.mjs`
- 罗盘补项目规则 → `compass-project-rules.mjs`
- 导出 Codex 对话 → `codex-thread-export.mjs --analyze-compass`

## 二、技术节点

| 节点 | 路径 | 当前职责 | 改动风险 |
|---|---|---|---|
| SKILL.md | plugins/compass-workflow/skills/compass-workflow/SKILL.md | Agent 行为定义主文件，343 行，含启动检查、语义入口、核心动作、脚本索引、Hook 说明、References 索引 | 影响所有罗盘用户 agent 行为；需同步更新 check.mjs 文档断言 |
| workflow.md | plugins/compass-workflow/skills/compass-workflow/references/workflow.md | 方法论参考：核心模型、基线有效性/过期、生命周期、旧基线升级、提交规则、审计输出 | SKILL.md 引用此文件；两者一致性影响 agent 理解准确性 |
| templates.md | plugins/compass-workflow/skills/compass-workflow/references/templates.md | 首页、基线、切片模板的完整定义 | init-compass 生成的模板来源；模板变更影响所有新项目 |
| migration-guide.md | plugins/compass-workflow/skills/compass-workflow/references/migration-guide.md | 目标项目接入和 legacy→v2 布局迁移的详细步骤 | 接入流程变更影响；需与 init-compass / compass-migrate-legacy 一致 |
| openai.yaml | plugins/compass-workflow/skills/compass-workflow/agents/openai.yaml | Codex agent 配置 | 仅影响 Codex 端 agent 行为 |

## 三、行为契约

**启动检查：**
- 当触发本 skill → 应只检测布局文件（AGENTS.md、index.md、baselines/、cuts/）是否存在，不逐个读全文 [可测]
- 当 legacy 布局 → 应额外检测 docs/能力基线/ 和 .claude/commands/ [可测]

**罗盘开工三步读取：**
- 当说"罗盘开工" → Step 1 应先跑 `compass-index.mjs`（不带 --write）拿全局快照，这是唯一的全局读取 [可测]
- 当快照显示目标模块有 active cut → Step 3 应按最近更新、状态和当前目标给推荐继续项，不要求用户重新指定 [可测]
- 当没有可信基线且马上要改非平凡模块 → 才走"基线"动作新建 [可测]

**切片审阅自动触发：**
- 当切片 plan 写入后 → 应自动启动 `subagent_type: "general-purpose"`, `model: "haiku"` 子代理审阅 [可测]
- 当存在 ❌ 项 → 应修复 plan 后重新审阅，不得跳过进入实施 [可测]
- 当 ⚠️ 超过 3 条 → 应升级 Pro 模型重审（model 参数改为当前会话模型） [可测]
- 当对应基线标注"改动风险高" → 应直接使用 Pro 模型审阅 [可测]
- 当基线文件不存在 → 审阅子代理应在"基线一致性"维度标记 ❌，说明"模块缺少基线文件，无法交叉验证" [可测]
- 当 AGENTS.md 不存在 → 应跳过文档交叉验证中依赖 AGENTS.md 的检查项，注明"项目无 AGENTS.md，已跳过该部分" [可测]
- 审阅子代理应逐条检查 5 维度：基线一致性 / 文档交叉验证 / 范围边界 / 任务可执行性 / 风险识别 [可测]
- 审阅报告写入切片 plan 同目录的 `-review.md` 后缀文件（或 legacy 对应路径） [可测]

**实施审阅自动触发：**
- 当代码改动完成后、同步之前 → 应自动启动 `subagent_type: "general-purpose"`, `model: "haiku"` 子代理审阅 [可测]
- 当存在 ❌ 项 → 应修复代码后重新审阅，不得跳过进入同步 [可测]
- 当 ⚠️ 超过 3 条 → 应升级 Pro 模型重审 [可测]
- 当切片 plan 文件缺失 → 审阅子代理应直接标记 ❌，说明"切片 plan 文件缺失，无法审阅" [可测]
- 当 diff 超过 2000 行 → 应优先关注 plan 声明的关键文件和新增/修改的入口文件 [可测]
- 审阅子代理应逐条检查 5 维度：范围合规 / 任务完成度 / 验收覆盖 / 回归风险 / 代码质量信号 [可测]
- 合规报告写入切片 plan 同目录的 `-impl-review.md` 后缀文件（或 legacy 对应路径） [可测]
- 优先用 `git diff HEAD`（未提交），工作区干净时用 `git diff {分支起点}..HEAD` [可测]

**同步判断：**
- 当改变模块职责、接口 contract、数据模型、路由、权限、持久化、跨模块行为、核心流程、明确行为契约或维护判断 → 应回写基线并归档切片 plan + 两份审阅报告 [可测]
- 当小 bug、小样式、文案、日志、测试补充、局部防御性修复或纯机械改名 → 可跳过或延迟同步 [可测]
- 同步时先读基线全文 → 对照 diff 和切片 plan 逐节增量更新 → 更新 verified-at 和 code-anchor → 归档切片 → 跑 `compass-index.mjs --write` [可测]
- code-anchor 指向代码 commit，不是 sync 文档 commit [可测]

**收工自动 commit：**
- 当改动属于本轮单一主题且提交边界清楚 → 自动 commit [可测]
- 当多主题、非本轮改动、验证失败或同步未完成 → 先按文件列出，汇报并等待确认 [可测]
- 若没有剩余改动 → 汇报无需提交 [可测]

**默认执行原则：**
- 先想清楚再动手；先定边界；只改必要部分；优先简单方案；优先最小相关验证 [可测]
- 外部服务发布前做非敏感形状校验（key/token 前缀、长度、占位符、引号），不打印密钥，说明本地预检还是已实际连通 [可测]
- 工作区干净 ≠ 提交边界干净：commit 前多主题改动先列出再确认 [可测]

**明确未保证：**
- 不保证 agent 在所有模型/平台上行为完全一致（依赖模型遵循 prompt 的能力）
- 脚本缺失时 skill 通过自然语言指导 agent 操作，但精确性不如脚本

## 四、当前实现状态与差距

1. **Skill 内容覆盖** → **完整**。8 个核心动作（含 2 个审阅关口）全部定义，5 个语义入口全部覆盖，脚本索引完整。
2. **AGENTS.md 引导** → **本项目当前无 AGENTS.md**。init-compass 可生成，但本仓库自身尚未初始化罗盘项目规则。
3. **legacy 路径兼容** → SKILL.md 中部分路径示例使用 v2 布局（docs/compass/），但通过脚本自动检测布局来适配。纯文档描述不完全覆盖 legacy 路径。

## 五、数据模型与持久化

**基线元数据（HTML 注释，位于基线文件顶部）：**
- `baseline-id`：稳定英文/拼音标识，跨文件引用
- `baseline-paths`：管辖源码路径前缀，逗号分隔，drift/hook 判断模块归属的依据
- `verified-at`：最后核对日期，YYYY-MM-DD
- `code-anchor`：对应代码 commit hash；纯文档修正写 `none`

**切片元数据（HTML 注释）：**
- `baseline-module`：对应基线文件名或 baseline-id

**审阅报告（Markdown）：**
- 切片审阅：`{切片文件名}-review.md`，5 维度表格 + 总结（✅/⚠️/❌ 计数）
- 实施审阅：`{切片文件名}-impl-review.md`，5 维度表格 + 总结

**AGENTS.md 标记区块：**
- `<!-- compass-agent-workflow:start -->` / `<!-- compass-agent-workflow:end -->`：agent 协作流程（insertBefore 锚点在前）
- `<!-- compass-workflow:start -->` / `<!-- compass-workflow:end -->`：罗盘工作流约束
- `<!-- compass-project-rules:auto:start -->` / `<!-- compass-project-rules:auto:end -->`：自动候选项目事实

## 六、依赖与边界

**依赖：**
- 脚本系统：所有确定性操作通过 `node {skill-dir}/scripts/{脚本}.mjs` 执行
- 质量门禁：check.mjs 中的文档断言检查 SKILL.md 内容完整性（行数阈值、关键短语存在性）
- 目标项目的 AGENTS.md：skill 行为以项目 AGENTS.md 为最高优先级（冲突时以 AGENTS.md 为准）

**被依赖：**
- 所有罗盘用户项目的 agent 决策
- init-compass 生成的 AGENTS.md / workflow.md 引用本 skill 的语义入口和任务分级

**边界：**
- 不实现确定性逻辑 → 脚本系统负责
- 不执行代码质量检查 → 质量门禁负责
- 不做版本管理 → 发版系统负责
- 罗盘只管理目标仓库内文件，不检索/迁移/归档仓库外的历史草稿

## 七、关键历史决策

1. **中文命名（dddd0c2）** —— 所有用户可见文件使用中文名（基线、切片、模板、首页），内部标识用英文 slug。降低中文用户理解门槛。
2. **legacy / v2 双布局兼容** —— 存量项目可能使用 `docs/能力基线/` + `docs/superpowers/plans/`，新项目推荐 `docs/compass/`。脚本和 skill 均需兼容两种布局，脚本自动检测。
3. **审阅关口内置于 SKILL.md（c46dda3 + ca20ddf）** —— 不新增独立脚本，审阅清单通过 prompt 指令内联。保持零依赖原则，审阅由 agent 执行。
4. **收工自动 commit（9b137a7）** —— 只有单一主题且边界清楚时才自动提交，否则汇报等待确认。平衡效率与安全。
5. **失败开放原则** —— Hook 和脚本任何异常 exit 0，绝不因自身问题卡住用户。这是所有脚本的铁律。
6. **半自动插件更新（d8dc230）** —— Stop hook 可自动更新插件包，但项目规则刷新（compass-upgrade）保持手动，防止自动覆盖用户定制。

## 八、技术债 / 脆弱点清单

1. **SKILL.md 长度（343 行）** —— check 阈值 400，继续新增功能会接近上限。可考虑拆分为多个 skill 或进一步精简 references 引用。
2. **审阅质量依赖模型能力** —— 切片审阅和实施审阅依赖 Haiku 模型遵循复杂 prompt，模型版本升级可能导致审阅质量回归。
3. **AGENTS.md 三区块一致性** —— compass-agent-workflow、compass-workflow、compass-project-rules:auto 三个标记区块的插入/更新逻辑分散在 init-compass、compass-upgrade、compass-project-rules 中，缺乏端到端的区块冲突恢复验证。
4. **legacy 路径在 SKILL.md 中不完整** —— 部分流程描述假定 v2 布局，虽然脚本自动适配，但 agent 阅读 SKILL.md 时可能对 legacy 路径产生混淆。

## 不写入本基线

- 本轮完成了什么。
- 下一步计划。
- cut 任务列表。
- 临时 QA 截图和人工待判断。
- 已解决且不再影响维护的历史问题。
- 大段源码索引或完整文件树。
