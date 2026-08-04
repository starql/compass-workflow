# 分级可信自动沉淀模块

- 基础版本：1.1 候选学习
- 增强版本：1.5 分级可信自动沉淀、1.6 有界自动学习 Hook
- 状态：1.5 已实现，1.6 已实现待完整验收

## 目标

在罗盘逐任务明确激活或项目级持久授权后，将项目探查、对话纠正和验证中出现的高价值事件按可信度自动分流，让可靠认知直接沉淀，让真正需要判断的异常进入审核队列。

1.5 在兼容 1.1 候选接口的基础上补齐：

```text
发现 → 来源与证据校验 → 可靠认知自动生效 / 异常进入审核
```

它不改变 1.0 已冻结的事实、关系、经验和地图作为权威数据与派生视图的基本模型。

## 高价值事件

- 用户纠正了项目理解；
- 用户确认长期有效的决定或约束；
- 找到不容易重新推导的根因；
- 方案因明确、可复用的理由被否决；
- 用户表达稳定项目偏好；
- 当前讨论形成未来可复用的结论。

普通任务进度、临时计划、未经验证的猜测、可轻易重新推导的信息和完整聊天摘要不是可沉淀事件。

## 价值门槛

提议至少满足：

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

- 只在罗盘逐任务激活或项目级自动学习授权后工作。
- 优先在事件发生现场判断；Stop Hook 仅在本轮增量未完成时续跑一次补漏。
- 用户明确表达的稳定决定、约束、纠正和偏好可自动保存为 `user-confirmed/active`。
- 经 Core 校验证据完整的事实、关系和场景可自动保存为 `evidence-supported/active`。
- 推断、歧义、证据不足和冲突保留为 `ai-inferred/candidate` 或 `needs-review`。
- 候选是例外缓冲区，不是全部认知的必经步骤。
- 不逐轮总结，不保存完整会话。
- 宿主 Agent 负责语义识别，Core 不调用第二个 LLM。
- Core 执行隐私、schema、项目隔离、来源分级、证据校验、查重、冲突和生命周期规则。
- 自动沉淀或候选处理失败不得阻塞当前开发任务。
- Hook 必须检查 `stop_hook_active` 和 `turn_id` 去重，不启动后台 Agent，不读取或保存完整 transcript。

## 有界 Hook 执行

1. `configure_auto_learning` 为当前 Git 项目保存授权和模式，同时把当前 Git 指纹设为初始检查点；若任务从非 Git 父工作区启动，可用 `workspaceCwd` 持久化该入口到目标 Git 项目的显式绑定。
2. `UserPromptSubmit` 先匹配当前 Git 项目；当前目录不是 Git 项目时只查询显式工作区绑定。未授权或进入工作区内其他 Git 项目时返回空结果，已授权时注入实际目标根目录、学习边界和当前增量路径。
3. Agent 在正常任务中提议高价值认知，并在最终答复前调用 `complete_auto_learning_cycle` 保存最新 commit、工作区指纹和处理时间。
4. Stop Hook 发现指纹尚未完成时只续跑一次；同一 `turn_id` 或 `stop_hook_active=true` 时直接放行。
5. Hook 或罗盘失败始终返回成功空结果，不阻塞普通开发。

工作区绑定只接受目标 Git 根目录的祖先路径；不递归搜索磁盘，不根据目录名推测项目。父工作区内存在其他 Git 项目时，它们仍按各自项目身份判断，不继承绑定项目的授权。

## 提议契约

认知提议至少包含：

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

关系提议继续使用 1.0 的 `relationType`、`from` 和 `to` 契约。提议不保存原始聊天，只保存足以解释来源的最小 provenance。

Core 额外返回分流结果：

```json
{
  "settlement": {
    "mode": "automatic | review | none",
    "status": "active | review-required | unchanged",
    "reasonCode": "explicit-user-statement | verified-evidence | conflict | insufficient-trust | duplicate"
  }
}
```

原有 `action` 字段和候选管理工具继续保留，保证旧调用兼容。

## 动作判断

候选与同项目已有记录比较后，只允许：

| 动作 | 含义 |
|---|---|
| `create-candidate` | 没有等价记录，创建新候选 |
| `merge-candidate` | 等价候选已存在，合并 provenance 和证据 |
| `mark-conflict` | 与现有记录主题相同但内容矛盾，保留双方并创建冲突 |
| `noop` | 内容重复、价值不足、范围不明或不应保存 |

自动分流不得删除、覆盖 active 记录。任何主题冲突都必须保留双方并进入人工处理。

## 自动沉淀矩阵

| 目标 | 必要条件 | 结果 |
|---|---|---|
| 经验 | `source.type=user-statement`，且事件是决定、约束、纠正或明确否决 | `user-confirmed/active` |
| 事实 | 记录证据非空且通过 Core 校验；`root-cause` 等事件标签不降低已验证事实的可信度 | `evidence-supported/active` |
| 关系 | 端点和记录证据通过 Core 校验；事件标签不替代证据判断 | `evidence-supported/active` |
| 场景 | 每一步引用 active relation 或有可验证的直接证据 | `evidence-supported/active` |
| 其他 | 推断、根因探索、证据不足、歧义或冲突 | 例外候选或待复核 |

## 例外审核规则

- `list_candidates` 返回当前项目候选及生成原因。
- `confirm_candidate` 必须指向候选 ID。
- `reject_candidate` 软拒绝候选，不物理删除。
- 旧版本遗留或无法自动分级的经验候选，经用户确认后可以成为 `user-confirmed/active`。
- 代码事实和关系只有在证据有效时才能成为 `evidence-supported/active`。
- 用户确认不能替代代码事实所需的源码或验证证据。
- 技术事实、关系或场景证据不足时由 Agent 继续核查，不向用户提出无法判断的机械确认问题。
- 与 active 记录冲突的候选不能静默转正。

## 公开能力

```text
propose_knowledge
list_candidates
confirm_candidate
reject_candidate
configure_auto_learning
complete_auto_learning_cycle
```

MCP 和 CLI 只做协议适配，全部调用同一 Core 服务。

## 数据流

```mermaid
flowchart LR
    A["罗盘激活后的高价值事件"] --> B["宿主 Agent 形成结构化提议"]
    B --> C["Core 隐私与契约校验"]
    C --> D["检索同项目相关记录"]
    D --> E{"动作判断"}
    E -->|"新信息"| F["创建临时记录"]
    E -->|"已有候选"| G["合并来源"]
    E -->|"存在矛盾"| H["例外候选 + 冲突"]
    E -->|"重复或低价值"| I["noop"]
    F --> J{"可信度分流"}
    G --> J
    J -->|"明确用户陈述"| K["用户确认的正式经验"]
    J -->|"证据校验通过"| M["有证据的正式认知"]
    J -->|"可信度不足"| N["例外候选"]
    H --> N
    N -->|"人工确认"| O["进入现有认知体系"]
    N -->|"拒绝"| L["soft reject"]
    K --> P["地图、文档与召回使用现有派生流程"]
    M --> P
    O --> P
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
- 无证据自动提升、自动删除和静默覆盖；
- 向量数据库、图数据库和额外 LLM provider；
- 通用 Agent 自我改写和 Skill 自动生成。

## 契约级验收

- 用户明确纠正可以自动成为正式经验；
- 普通任务进度不会形成候选；
- 候选具体、范围明确且可复用；
- 敏感信息不会成为候选；
- AI 推断不会伪装成用户确认；
- 完全重复的候选只合并来源；
- 矛盾候选保留双方并进入冲突；
- 未激活罗盘时不能创建候选；
- 证据通过校验的事实、关系和场景可以自动转正；
- 推断、证据不足和冲突仍需人工处理；
- 无有效证据的代码事实和关系不能转正；
- 拒绝候选后普通召回不再返回；
- MCP 与 CLI 对相同提议返回一致动作；
- 候选处理失败不阻塞普通开发。
