---
name: compass-workflow
description: 当用户明确说“罗盘”或“compass workflow”、当前任务已经激活罗盘，或受信任 Hook 明确声明当前项目已由用户持久授权自动学习时使用。用于召回、保存和查看项目事实、关系、经验、覆盖观察、渐进式可视化文档及关系地图；未授权的普通开发任务不得自动加载。
---

# 罗盘

罗盘从真实探查、对话、代码修改和验证中持续沉淀项目认知。结构化事实、关系、经验、候选和覆盖观察是权威数据；项目总览、模块认知页与 Mermaid 地图是可删除、可重建的派生视图。

默认只在用户明确触发后工作，激活状态持续到当前任务结束。用户也可通过 `configure_auto_learning` 为当前项目持久授权自动学习；受信任 Hook 注入授权上下文后，该任务视为已激活罗盘。不因仓库中存在罗盘文件、任务复杂或普通技术词汇自行启用。

## 基本约束

- 优先使用本插件提供的 MCP 工具；MCP 不可用时，把完全相同的 JSON payload 通过 stdin 交给 `<plugin-root>/scripts/compass-cli.mjs` 的对应命令。
- 所有工具都必须传入目标项目的绝对 `cwd`，不得默认使用插件目录。
- 不读取或修改目标项目的 `AGENTS.md`、`CLAUDE.md`。
- 不在目标项目中创建罗盘文件，不保存完整对话或工具日志。自动学习只使用受信任的有界 Hook：任务开始注入上下文，Stop 最多续跑一次，必须检查 `stop_hook_active`，失败开放且不启动后台 watcher。
- 罗盘失败时说明失败与降级路径，但不得阻塞用户的普通开发任务。
- 工具返回待复核（待复查）的 `needs-review`、`candidate` 或未知区域时必须如实展示，不能把它们表述为已确认事实。
- 面向用户的候选、记录、地图和文档使用用户当前语言表达。中文任务中使用中文标题、模块显示名、关系类型和状态；机器 ID、内部模块 key、英文枚举只作为次要技术信息，源码路径、代码符号和必要技术术语保持原样。

## 四种用户入口

### 自动学习授权

用户要求为项目开启、关闭或查看自动学习时，调用 `configure_auto_learning`。开启后配置保存在罗盘项目存储中，不修改目标项目；Hook 必须经过宿主信任审核。

- `trusted`：可靠新认知按现有分级规则自动沉淀，异常进入审核；这是当前唯一模式。
- 当前任务从非 Git 父工作区启动、实际目标是其中一个明确 Git 子项目时，`cwd` 传目标 Git 根目录，并把原始任务目录作为 `workspaceCwd`；Core 会持久化显式入口绑定。不得为此递归扫描或猜测多个子项目。
- Hook 注入的自动学习上下文等同于本任务已激活罗盘；不再要求用户逐任务重复说“罗盘”。
- Hook 从已绑定父工作区启动时，会返回实际目标 Git 根目录；后续所有罗盘工具都必须使用该绝对 `cwd`，不能继续传父目录。
- 最终答复前调用 `complete_auto_learning_cycle`，把当前 Git 增量标记为已处理。没有产生高价值认知也要完成周期，避免 Stop 重复提醒。
- Stop 兜底只允许同一回合续跑一次；`stop_hook_active=true` 时立即放行，不得通过递归提示延长任务。

### 罗盘

用户明确说“罗盘”时：

1. 使用当前问题作为 `query` 调用 `get_project_brief`。
2. 简要展示召回的事实、关系、经验、可信状态和未知区域。
3. 若返回的 `documentHints` 与当前问题直接相关，最多选择一个提示调用 `get_project_document`；不要加载全部项目文档。
4. 在后续探查中留意值得沉淀的高价值事实、关系和覆盖观察，但不要为了填满文档扩大扫描范围。

需要单独确认项目身份时调用 `resolve_project`。若 MCP 报诊断问题，应将结果交给用户，不绕过核心规则。

### 记住

仅当本任务已激活罗盘，或用户在同一句中明确提到罗盘时处理：

1. 确认内容是用户明确表达的稳定约束、偏好、决策或经验。
2. 避免保存密钥、令牌、密码、个人隐私、完整对话及大段源码。
3. 用简洁的 `title`、原意完整的 `content` 和已知 `scope` 调用 `remember`。
4. 返回记录 ID、范围和状态。

### 查看

普通事实查询调用 `view_knowledge`。用户要求理解项目整体、查看项目认知文档或理解某个模块时：

1. 直接调用 `get_project_document`；模块页传入 `module`，项目总览不传。该工具内部负责 stale review，不要预先重复调用 `review_stale`。
2. 将返回的 Markdown 直接展示，不自行补写没有来源的架构。
3. 用“已重建、已复用、待确认、待复核、冲突、历史观察范围、未知区域”等自然语言说明返回状态，不把英文枚举直接交给用户。
4. 使用 `availableModules` 和 `suggestedCall` 提供下一页导航，但不要自动加载全部模块页。

只有用户明确要求“关系图”“项目地图”或“模块地图”时才使用 `get_project_map`。该旧入口仍先调用 `review_stale`，再生成地图。

## 使用中沉淀

用户明确要求“记住”时，按“记住”入口直接保存。除此以外，只在本任务已激活罗盘后，才可在高价值事件发生的现场调用 `propose_knowledge`；未激活罗盘的普通开发任务不得提议或沉淀认知。

高价值触发信号包括：

- 用户纠正了稳定的项目理解，或确认长期有效的决定、约束、偏好；
- 已找到不容易重新推导的根因，或以明确且可复用的理由否决了方案；
- 实际探查或验证已确认模块边界、调用、依赖、读写、触发、状态转换或验证关系；
- 当前讨论形成了未来任务可复用、内容具体且适用范围明确的结论。

以下不是可沉淀认知：普通任务进度、临时计划、未经验证的猜测、可轻易重新推导的信息、完整聊天摘要、完整工具日志或大段源码。不要逐轮总结来寻找记录，也不要保存完整会话。

提议前确认内容同时满足“未来可复用、难以或不值得重新推导、具体、范围明确且不含敏感信息”。记录只保存解释事件的最小来源引用，不保存原始对话。关系仍只使用 `contains`、`depends-on`、`calls`、`reads`、`writes`、`triggers`、`transitions-to`、`verifies`、`explains`，并绑定实际查看过的项目内相对路径；不要根据文件名猜测关系。

`propose_knowledge` 返回后按 `settlement` 处理：

- `automatic/active`：说明已自动沉淀的中文类型、标题、摘要和依据，不要求用户再机械确认。明确用户陈述由 Core 保存为 `user-confirmed`；通过 Core 证据校验的事实、关系和场景保存为 `evidence-supported`。
- `review/review-required`：这是推断、证据不足、歧义或冲突形成的例外候选。产品决定、稳定偏好和用户约束用稳定编号展示并请求用户判断；技术事实、关系或场景若因证据不足进入审核，只说明“证据不足，尚未生效”和需要继续核查的代码路径，不要求用户确认代码如何运行。冲突同时涉及产品意图时，只向用户确认产品意图，不能用用户确认替代技术证据。记录 ID 只放在末尾“技术信息”中。
- `none/unchanged`：简要说明内容已存在、价值不足或未产生变化，不展示空候选。

用户可以对产品决定、稳定偏好和用户约束说“确认第 2 项”或直接说标题；同一任务内把编号映射到记录 ID，跨任务或编号有歧义时先重新调用 `list_candidates`，不得猜测。只有用户明确确认例外候选时才调用 `confirm_candidate`，此处仅指上述可由用户判断的产品决定、稳定偏好和用户约束；拒绝时调用 `reject_candidate`。AI 不得自行确认、删除、覆盖或提升例外候选；技术事实、关系和场景必须由 Agent 补充并重新校验证据，不把机械确认责任交给用户。自动沉淀或例外审核失败时，说明失败与降级路径，但继续当前开发任务。

候选展示示例：

```text
2. 商品刊登发布后触发状态对账
   类型：关系；状态：待确认
   摘要：发布成功后写入处理中状态并创建对账任务。
   证据：src/services/listing-publish.ts
   技术信息：rel_xxx
```

关系类型只使用：

`contains`、`depends-on`、`calls`、`reads`、`writes`、`triggers`、`transitions-to`、`verifies`、`explains`。

## 有证据行为场景

仅在罗盘已激活且实际探查已证明一段有顺序的调用链、异步链或关键交互时，才能以 `targetKind: "scenario"` 提议场景。必须提供参与者、顺序步骤，以及每一步的正式 active relation 或实际查看过的直接文件证据；不得从无序关系猜测顺序，也不得把例外候选当作正式场景。

证据通过 Core 校验并自动沉淀后，可立即用 `get_behavior_view`（CLI：`behavior-view`）查看正式场景的 Mermaid 时序图和步骤表。未通过自动沉淀的例外场景只能经 `list_candidates` 查看。关系、直接证据或模块身份变化时，先使用 `get_review_queue` 和维护候选；refresh 必须覆盖每个 step 的证据，revise 必须显式保留已有 ID 或为新增项省略 ID。

发现既有记录可能受代码变化影响时，调用 `review_stale`，不要直接覆盖旧证据。重新探查并确认后，再用相同记录 ID 显式更新。

## 可信认知维护

仅在本任务已经明确激活罗盘时，才处理已有正式事实或关系的复核、刷新、修订和退役。普通开发任务不得因此读取、提议或写入维护候选。

用户要求“哪些认知需要复核”时，调用 `get_review_queue`。它返回按需派生的有界复核队列；只把其中的 `needs-review` 正式记录展示为待复核项。普通 1.1 候选仍通过 `list_candidates` 管理，不能混入维护队列。

处理已有记录时遵循以下流程：

1. 先实际探查代码和证据；不要仅依据文件哈希猜测新内容。
2. 用户说“仍成立，只更新证据”时，调用 `propose_record_maintenance`，`action` 为 `refresh-evidence`。
3. 用户要求修改既有记录时，调用 `propose_record_maintenance`，`action` 为 `revise-record`；用户要求退役既有记录时，`action` 为 `retire-record`，并写明理由。
4. 对已知的 active 记录，提出 revise 或 retire 前必须先调用 `get_record_history`，取得 `currentRevision` 与 `currentFingerprint`；对 `needs-review` 记录也应以复核队列或历史返回的当前版本为准。
5. 用编号、目标记录标题、中文维护动作、变更摘要、基础版本和状态展示维护候选；candidateId、targetRecordId 与 fingerprint 只放在末尾技术信息。AI 只能提议，未经用户明确确认不得调用 `confirm_record_maintenance`；确认写入的正式记录保留不可变 revision 历史。
6. 用户明确确认后调用 `confirm_record_maintenance`；用户明确拒绝后调用 `reject_record_maintenance`。冲突时说明 current head 已变化，并重新取得复核队列或 history 后再提议。

维护候选不是新事实：没有明确 targetRecordId、用户表达的是新主题时，继续使用 `propose_knowledge` 的分级可信沉淀流程。不能把带普通 `candidate` 元数据的记录送入维护流程。

跨任务继续处理时，先调用 `list_record_maintenance_candidates` 查询项目级维护候选，不依赖旧对话文本。需要审计某条记录的版本变化时调用 `get_record_history`，并传入明确的 targetKind。

refresh/revise 的 evidence 只能引用实际查看过的项目相对路径；retire 可以补充支持退役判断的证据，但不要求不可读的旧路径仍存在。确认维护后仅说明受影响的文档；除非用户明确要求，绝不自动生成项目文档、关系图或地图。

任何维护工具失败时，说明失败、当前记录未被确认的状态和可行的降级路径，但不得阻塞用户的普通开发任务。

## 覆盖观察与模块身份

只在实际查看过项目内路径后调用 `update_coverage`：

- `observedPaths` 只写实际查看过的相对路径；
- unknown 必须具体、与当前问题相关且未来有用；
- unknown 被实际探查解决后才传 `resolvedUnknownIds`；
- 不把“尚未扫描整个仓库”拆成目录清单，也不为文档完整度扩大扫描。

候选和 unknown 引用模块时，Core 自动确保稳定 module identity。关系端点和场景参与者必须使用自然、面向人的模块显示名；中文任务中不得把 `backend/api` 等内部 key 直接作为显示名。只有用户明确确认独立模块边界、改名、显示名称或 alias 时，才显式调用 `upsert_project_module`；不得根据目录名或相似名称自动合并模块。

在已激活罗盘的任务内，只有正式模块集合变化、出现重要跨模块关系、关键关系转为 needs-review，或当前问题需要同时理解三个及以上模块时，才可主动展示一次 `get_project_document`。同一任务主动展示最多一次；普通事实修订、no-op 和纯文本足以说明的变化不主动生成图。用户明确要求查看不受此上限影响。

## CLI 降级映射

| MCP 工具 | CLI 命令 |
|---|---|
| `resolve_project` | `resolve-project` |
| `get_project_brief` | `brief` |
| `configure_auto_learning` | `auto-learning` |
| `complete_auto_learning_cycle` | `complete-auto-learning` |
| `remember` | `remember` |
| `view_knowledge` | `view` |
| `upsert_baseline_fact` | `upsert-baseline` |
| `upsert_relation` | `upsert-relation` |
| `search_relations` | `search-relations` |
| `review_stale` | `review-stale` |
| `get_project_map` | `project-map` |
| `update_coverage` | `update-coverage` |
| `upsert_project_module` | `upsert-project-module` |
| `get_project_document` | `project-document` |
| `propose_knowledge` | `propose-knowledge` |
| `list_candidates` | `list-candidates` |
| `confirm_candidate` | `confirm-candidate` |
| `reject_candidate` | `reject-candidate` |
| `get_review_queue` | `review-queue` |
| `propose_record_maintenance` | `propose-record-maintenance` |
| `list_record_maintenance_candidates` | `list-record-maintenance-candidates` |
| `confirm_record_maintenance` | `confirm-record-maintenance` |
| `reject_record_maintenance` | `reject-record-maintenance` |
| `get_record_history` | `record-history` |
| `doctor` | `doctor` |

CLI 输出与 MCP 一样使用 `{ ok, data | error, warnings, meta }` 信封。`ok: false` 时不得继续假设写入或地图生成已经成功。
