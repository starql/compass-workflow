# Compass 最小认知可视化闭环实施方案

**状态：** 实施中
**日期：** 2026-07-30
**目标版本：** 1.0.0 原型闭环

## 1. 目标

实现一条可以在真实项目中验证的最小纵向闭环：

```text
显式激活罗盘
→ 探查当前模块
→ 保存有证据的事实与关系
→ 生成带证据和可信状态的 Mermaid 模块地图
→ 代码证据发生变化
→ 受影响事实与关系进入待复查
→ 重新生成受影响视图
→ 下一个任务召回这些认知
```

闭环完成后，罗盘首次具备 README 最新定义中的三个关键性质：

1. 项目认知来自真实使用过程，而不是一次性全仓扫描；
2. 结构化事实与关系是权威数据，可视化只是可重建的派生视图；
3. 代码变化会传播为认知状态变化，不让旧图继续伪装成当前事实。

## 2. 本轮不做

- 不建立完整代码图谱；
- 不接入 AST、LSP、向量数据库或图数据库；
- 不实现独立 Web UI 和拖拽编辑器；
- 不后台监听文件、对话或 Stop 事件；
- 不自动保存完整对话和工具日志；
- 不一次性生成全仓 Wiki；
- 不实现团队同步和远端托管；
- 不修改目标项目中的任何文件；
- 不自动将 AI 候选提升为用户确认事实。

## 3. 产品交互

用户仍然只需要理解三个概念：

### 3.1 罗盘

激活当前任务的罗盘能力，解析项目身份并召回与当前问题相关的事实、关系和经验。

### 3.2 记住

保存用户明确确认的项目经验或约束。

### 3.3 查看

查询认知或生成视图：

```text
查看当前项目认知
查看登录模块
查看项目地图
查看登录模块地图
```

探查中确认重要模块职责、调用、依赖、数据流或验证关系时，Agent 可以在罗盘已激活的前提下写入候选或有证据记录。没有证据的 AI 推断只能保持 `candidate`。

## 4. 数据契约

### 4.1 统一记录类型

在现有记录信封中增加：

```js
kind = ["baseline-fact", "experience", "relation"]
```

事实和经验继续沿用现有字段。关系额外包含：

```json
{
  "kind": "relation",
  "relationType": "calls",
  "from": {
    "key": "cli",
    "label": "Compass CLI",
    "module": "plugin-runtime",
    "path": "plugins/compass-workflow/scripts/compass-cli.mjs"
  },
  "to": {
    "key": "service",
    "label": "CompassService",
    "module": "core",
    "path": "plugins/compass-workflow/core/service.mjs"
  }
}
```

第一阶段固定支持：

```js
relationType = [
  "contains",
  "depends-on",
  "calls",
  "reads",
  "writes",
  "triggers",
  "transitions-to",
  "verifies",
  "explains"
]
```

关系与事实使用相同的：

- `authority`；
- `lifecycle`；
- `evidence`；
- `provenance`；
- `verification`；
- `revision`；
- `supersedes`。

关系保存在：

```text
~/.compass/projects/<project-id>/relations/<relation-id>.json
```

### 4.2 证据快照

当事实或关系以仓库文件作为证据写入时，核心自动补充：

```json
{
  "path": "src/auth/service.ts",
  "fileHash": "sha256:...",
  "gitCommit": "...",
  "dirty": true
}
```

约束：

- `path` 必须是项目根目录内的相对路径；
- 文件存在时记录完整文件哈希；
- 目录证据只验证存在性；
- 无效或越界路径拒绝写入；
- 不把文件内容复制到罗盘存储。

### 4.3 新鲜度

检查规则：

1. 证据路径不存在：记录进入 `needs-review`；
2. 当前文件哈希与保存的 `fileHash` 不同：记录进入 `needs-review`；
3. 完全匹配：保持当前可信状态；
4. 已失效记录不会仅因再次查看而更新证据快照；
5. Agent 重新探查并确认后，必须显式更新记录，才能恢复为 `active`。

检查结果写入 `verification`，至少包含：

```json
{
  "status": "verified",
  "verifiedAt": "2026-07-30T00:00:00.000Z",
  "issues": []
}
```

或：

```json
{
  "status": "stale",
  "verifiedAt": "2026-07-30T00:00:00.000Z",
  "issues": [
    {
      "type": "content-changed",
      "path": "src/auth/service.ts"
    }
  ]
}
```

### 4.4 派生视图

首个视图为项目或模块关系地图，保存在：

```text
~/.compass/projects/<project-id>/derived/views/project-map.md
~/.compass/projects/<project-id>/derived/views/module-<slug>.md
```

同时保存只包含派生元数据的 JSON：

```json
{
  "schemaVersion": 1,
  "projectId": "prj_...",
  "viewId": "module-auth",
  "viewType": "module-map",
  "scope": {
    "module": "auth"
  },
  "recordIds": ["base_...", "rel_..."],
  "sourceFingerprint": "sha256:...",
  "generatedAt": "2026-07-30T00:00:00.000Z"
}
```

规则：

- Markdown 使用 Mermaid `flowchart LR`；
- 节点来自关系端点，不复制为新的权威事实；
- 边显示关系类型和状态；
- `active`、`candidate`、`needs-review` 使用不同视觉样式；
- 图后列出记录 ID、证据路径、可信状态和未知区域；
- 输入记录指纹未变化时复用现有视图，不重复写入；
- 当前只有一个项目视图和按模块划分的视图，因此“增量更新”指只重建被请求且指纹变化的视图。

## 5. 核心接口

`CompassService` 增加：

```text
upsertRelation
searchRelations
reviewStale
projectMap
```

并调整：

- `brief`：召回事实、关系和经验；
- `view`：返回事实、关系、经验和冲突；
- `upsertBaseline`：写入时自动捕获证据快照；
- `verifyBaseline`：同时检查路径存在性和文件哈希；
- `exportData`：排除可重建的 `derived/`。

CLI 增加：

```text
upsert-relation
search-relations
review-stale
project-map
```

`project-map` 支持：

```json
{
  "cwd": "/project",
  "module": "auth"
}
```

## 6. MCP 最小工具集

本轮只暴露闭环实际需要的工具：

```text
resolve_project
get_project_brief
remember
view_knowledge
upsert_baseline_fact
upsert_relation
search_relations
review_stale
get_project_map
doctor
```

MCP handler 只做输入校验和结果适配，所有业务规则必须复用 `CompassService`。

MCP 构建产物为单文件：

```text
plugins/compass-workflow/mcp/dist/server.mjs
```

分发产物运行时不能依赖目标项目安装 npm 包。

## 7. Skill 行为

当前旧版“开工、收工、目标、切片、同步、审计”Skill 直接替换为 1.0 最小编排 Skill。

Skill 必须：

- 仅在用户明确说“罗盘”或当前任务已经激活罗盘时使用；
- 激活时先调用 `get_project_brief`；
- 用户说“记住”时调用 `remember`；
- 探查确认高价值事实或关系时调用对应 upsert 工具；
- 生成地图前调用 `review_stale`；
- 用户查看项目或模块地图时调用 `get_project_map`；
- 把返回的 Mermaid Markdown 直接展示给用户；
- 不读取或修改目标项目的 `AGENTS.md`、`CLAUDE.md`；
- 不注册 Stop hook；
- MCP 不可用时使用同一核心的 CLI；
- 罗盘失败时明确降级，但不阻塞普通开发。

## 8. 测试闭环

至少覆盖一个真实文件变化场景：

1. 创建临时 Git 项目；
2. 写入入口文件和服务文件；
3. 保存一条有证据事实；
4. 保存一条 `calls` 关系；
5. 生成模块地图，断言包含 Mermaid、关系、记录 ID 和证据；
6. 通过 `brief` 召回该关系；
7. 修改证据文件；
8. 再次生成地图；
9. 断言事实或关系进入 `needs-review`，地图显示待复查；
10. 重新探查并更新关系；
11. 断言关系恢复 `active`；
12. 相同输入再次生成时复用派生视图；
13. 断言目标项目中没有出现罗盘文件。

同时覆盖：

- 关系枚举和端点校验；
- 证据路径越界拒绝；
- MCP `tools/list` 和最小工具调用；
- Skill 不再包含旧版顶层入口；
- Manifest 引用的 `.mcp.json` 和构建产物存在。

## 9. 子任务与文件边界

### A. 核心认知层

负责：

- `plugins/compass-workflow/core/evidence.mjs`
- `plugins/compass-workflow/core/relations.mjs`
- `plugins/compass-workflow/core/views.mjs`
- `plugins/compass-workflow/core/record-schema.mjs`
- `plugins/compass-workflow/core/baseline.mjs`
- `plugins/compass-workflow/core/recall.mjs`
- `plugins/compass-workflow/core/service.mjs`

验收：Core 可以独立完成保存、召回、失效和地图重建。

### B. 插件接口层

负责：

- `plugins/compass-workflow/scripts/compass-cli.mjs`
- `plugins/compass-workflow/.mcp.json`
- `plugins/compass-workflow/mcp/src/server.mjs`
- `plugins/compass-workflow/skills/compass-workflow/SKILL.md`
- 新 Skill 直接需要的 references
- `scripts/build-mcp.mjs`
- `package.json` 中 MCP 构建命令

验收：CLI 与 MCP 都只调用 Core；Skill 已切换为新交互。

### C. 测试层

负责：

- `tests/compass-v1/helpers.mjs`
- `tests/compass-v1/knowledge-visual-loop.test.mjs`
- `tests/compass-v1/bundle-contract.test.mjs`
- `tests/compass-v1/mcp.test.mjs`

验收：测试表达本方案契约，不通过修改实现来迁就测试。

### D. 主 Agent 集成

负责：

- 审查 A/B/C 的契约一致性；
- 处理跨层接口差异；
- 更新 `scripts/check.mjs`；
- 更新 README 当前实现状态；
- 构建 MCP 分发产物；
- 运行精确测试和 `pnpm check`；
- 保留用户工作区中的既有改动，不创建 Git 提交。

## 10. 完成标准

以下条件全部满足才算闭环完成：

- 用户可通过 Skill、MCP 或 CLI 保存有证据的事实与关系；
- `brief` 可以在新任务中召回关系；
- 可以生成项目或模块 Mermaid 地图；
- 地图能回到记录 ID 和源码证据；
- 修改证据文件后，相关记录会进入待复查；
- 待复查状态会出现在重新生成的地图中；
- 重新确认记录后地图恢复当前状态；
- 未变化视图不会重复重建；
- 目标项目不产生罗盘文件；
- MCP 构建和最小端到端测试通过；
- `pnpm check` 通过；
- 旧版 Skill 入口不再出现在分发包；
- 未创建 Git 提交。
