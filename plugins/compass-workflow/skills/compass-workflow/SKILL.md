---
name: compass-workflow
description: 仅当用户明确说“罗盘”或“compass workflow”，或当前任务已经明确激活罗盘时使用。用于召回、保存和查看项目事实、关系、经验及可视化地图；普通开发任务不得自动加载。“记住”和“查看”只有与罗盘同句出现，或本任务已激活罗盘时才属于本技能。
metadata:
  short-description: 随项目使用持续生长的认知与可视化系统
  version: "1.0"
---

# 罗盘

罗盘从真实探查、对话、代码修改和验证中持续沉淀项目认知。结构化事实、关系与经验是权威数据；Mermaid 地图是可重建的派生视图。

只在用户明确触发后工作。激活状态只持续到当前任务结束，不因仓库中存在罗盘文件、任务复杂或普通技术词汇而自行启用。

## 基本约束

- 优先使用本插件提供的 MCP 工具；MCP 不可用时，把完全相同的 JSON payload 通过 stdin 交给 `<plugin-root>/scripts/compass-cli.mjs` 的对应命令。
- 所有工具都必须传入目标项目的绝对 `cwd`，不得默认使用插件目录。
- 不读取或修改目标项目的 `AGENTS.md`、`CLAUDE.md`。
- 不在目标项目中创建罗盘文件，不注册自动 Stop hook，不保存完整对话或工具日志。
- 罗盘失败时说明失败与降级路径，但不得阻塞用户的普通开发任务。
- 工具返回 `needs-review`、`candidate` 或未知区域时必须如实展示，不能把它们表述为已确认事实。

## 三种用户入口

### 罗盘

用户明确说“罗盘”时：

1. 使用当前问题作为 `query` 调用 `get_project_brief`。
2. 简要展示召回的事实、关系、经验、可信状态和未知区域。
3. 在后续探查中留意值得沉淀的高价值事实或关系，但不要为了填满地图扩大扫描范围。

需要单独确认项目身份时调用 `resolve_project`。若 MCP 报诊断问题，应将结果交给用户，不绕过核心规则。

### 记住

仅当本任务已激活罗盘，或用户在同一句中明确提到罗盘时处理：

1. 确认内容是用户明确表达的稳定约束、偏好、决策或经验。
2. 避免保存密钥、令牌、密码、个人隐私、完整对话及大段源码。
3. 用简洁的 `title`、原意完整的 `content` 和已知 `scope` 调用 `remember`。
4. 返回记录 ID、范围和状态。

### 查看

普通认知查询调用 `view_knowledge`。用户要求项目地图或模块地图时：

1. 先调用 `review_stale`，让代码证据变化传播为待复查状态。
2. 再调用 `get_project_map`；模块地图传入 `module`，项目地图不传。
3. 将返回的 Mermaid Markdown 直接展示，不自行重画或隐藏状态、记录 ID、证据与未知区域。

## 使用中沉淀

只保存会明显降低后续理解成本的认知：

- 模块职责、边界或重要约束；
- 已验证的调用、依赖、读写、触发、状态转换或验证关系；
- 用户纠正过的项目理解；
- 对未来任务仍有影响的决策和经验。

事实调用 `upsert_baseline_fact`，关系调用 `upsert_relation`。每条有证据记录应绑定实际查看过的项目内相对路径；不要根据文件名猜测关系。没有证据的 AI 推断只能保持 `ai-inferred/candidate`，不得自动提升为当前事实。用户明确确认也不能替代代码事实所需的源码证据。

关系类型只使用：

`contains`、`depends-on`、`calls`、`reads`、`writes`、`triggers`、`transitions-to`、`verifies`、`explains`。

发现既有记录可能受代码变化影响时，调用 `review_stale`，不要直接覆盖旧证据。重新探查并确认后，再用相同记录 ID 显式更新。

## CLI 降级映射

| MCP 工具 | CLI 命令 |
|---|---|
| `resolve_project` | `resolve-project` |
| `get_project_brief` | `brief` |
| `remember` | `remember` |
| `view_knowledge` | `view` |
| `upsert_baseline_fact` | `upsert-baseline` |
| `upsert_relation` | `upsert-relation` |
| `search_relations` | `search-relations` |
| `review_stale` | `review-stale` |
| `get_project_map` | `project-map` |
| `doctor` | `doctor` |

CLI 输出与 MCP 一样使用 `{ ok, data | error, warnings, meta }` 信封。`ok: false` 时不得继续假设写入或地图生成已经成功。
