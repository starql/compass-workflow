# 增量候选学习模块

- 目标版本：1.1
- 状态：已实现，待真实使用调优

## 目标

在罗盘明确激活后，将项目探查、对话纠正和验证中出现的高价值事件转为可审核候选，让项目认知在使用中增量生长。

1.1 补齐：

```text
发现 → 候选 → 查重或冲突 → 审核 → 转正或拒绝
```

它不改变 1.0 已冻结的事实、关系、经验和地图作为权威数据与派生视图的基本模型。

## 候选事件

- 用户纠正了项目理解；
- 用户确认长期有效的决定或约束；
- 找到不容易重新推导的根因；
- 方案因明确、可复用的理由被否决；
- 用户表达稳定项目偏好；
- 当前讨论形成未来可复用的结论。

普通任务进度、临时计划、未经验证的猜测、可轻易重新推导的信息和完整聊天摘要不是候选事件。

## 价值门槛

候选至少满足：

1. 未来任务可能复用；
2. 下次不容易或不值得重新推导；
3. 内容足够具体；
4. 适用范围明确；
5. 不包含敏感信息。

架构决定额外参考：

- 难以逆转；
- 缺少上下文时会令人意外；
- 存在真实取舍。

## 核心规则

- 只在罗盘激活后工作。
- 在事件发生现场判断，不等待 Stop hook。
- 只生成 `ai-inferred/candidate`。
- 不自动提升为正式认知。
- 不逐轮总结，不保存完整会话。
- 宿主 Agent 负责语义识别，Core 不调用第二个 LLM。
- Core 只执行隐私、schema、项目隔离、查重、冲突和生命周期规则。
- 候选失败不得阻塞当前开发任务。

## 候选契约

候选提议至少包含：

```json
{
  "targetKind": "experience | baseline-fact | relation",
  "eventType": "user-correction | decision | constraint | root-cause | rejected-approach | verified-fact | verified-relation",
  "title": "简短标题",
  "content": "可独立理解的内容",
  "scope": {
    "modules": [],
    "paths": []
  },
  "evidence": [],
  "source": {
    "type": "user-statement | exploration | code-change | verification",
    "reference": "current-task"
  },
  "value": {
    "futureUseful": true,
    "hardToRecompute": true,
    "specific": true,
    "scoped": true
  }
}
```

关系候选继续使用 1.0 的 `relationType`、`from` 和 `to` 契约。候选不保存原始聊天，只保存足以解释来源的最小 provenance。

## 动作判断

候选与同项目已有记录比较后，只允许：

| 动作 | 含义 |
|---|---|
| `create-candidate` | 没有等价记录，创建新候选 |
| `merge-candidate` | 等价候选已存在，合并 provenance 和证据 |
| `mark-conflict` | 与现有记录主题相同但内容矛盾，保留双方并创建冲突 |
| `noop` | 内容重复、价值不足、范围不明或不应保存 |

AI 不得通过候选学习直接删除、覆盖或提升 active 记录。

## 审核规则

- `list_candidates` 返回当前项目候选及生成原因。
- `confirm_candidate` 必须指向候选 ID。
- `reject_candidate` 软拒绝候选，不物理删除。
- 经验候选经用户确认后可以成为 `user-confirmed/active`。
- 代码事实和关系只有在证据有效时才能成为 `evidence-supported/active`。
- 用户确认不能替代代码事实所需的源码或验证证据。
- 与 active 记录冲突的候选不能静默转正。

## 公开能力

```text
propose_knowledge
list_candidates
confirm_candidate
reject_candidate
```

MCP 和 CLI 只做协议适配，全部调用同一 Core 服务。

## 数据流

```mermaid
flowchart LR
    A["罗盘激活后的高价值事件"] --> B["宿主 Agent 形成结构化提议"]
    B --> C["Core 隐私与契约校验"]
    C --> D["检索同项目相关记录"]
    D --> E{"动作判断"}
    E -->|"新信息"| F["创建候选"]
    E -->|"已有候选"| G["合并来源"]
    E -->|"存在矛盾"| H["候选 + 冲突"]
    E -->|"重复或低价值"| I["noop"]
    F --> J["候选审核"]
    G --> J
    H --> J
    J -->|"确认"| K["进入现有认知体系"]
    J -->|"拒绝"| L["soft reject"]
    K --> M["地图与召回使用现有派生流程"]
```

## 上游复用

- LangMem：结构化抽取、insert/patch 和 manager/store 分层；
- Hermes Agent：学习信号、pending 和 approve/reject；
- Mem0：ADD/UPDATE/NONE 动作判断；
- Graphiti：episode provenance、查重、矛盾和失效；
- Engram：项目观察、冲突和项目隔离；
- Matt Pocock Skills：ADR 保存门槛和人类最终确认。

固定版本、目标文件、许可证和排除项见 `docs/research/compass-v1.1-source-audit.md`。

## 非目标

- 后台 watcher、定时任务和 Stop hook；
- 完整聊天、工具日志和执行轨迹存储；
- 自动全仓扫描；
- 自动提升、自动删除和静默覆盖；
- 向量数据库、图数据库和额外 LLM provider；
- 通用 Agent 自我改写和 Skill 自动生成。

## 契约级验收

- 用户纠正可以形成候选；
- 普通任务进度不会形成候选；
- 候选具体、范围明确且可复用；
- 敏感信息不会成为候选；
- AI 候选不会伪装成用户确认。
- 完全重复的候选只合并来源；
- 矛盾候选保留双方并进入冲突；
- 未激活罗盘时不能创建候选；
- 经验候选可以经用户确认转正；
- 无有效证据的代码事实和关系不能转正；
- 拒绝候选后普通召回不再返回；
- MCP 与 CLI 对相同提议返回一致动作；
- 候选处理失败不阻塞普通开发。
