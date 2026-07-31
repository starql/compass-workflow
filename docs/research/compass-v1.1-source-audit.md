# 罗盘 1.1 候选学习来源审计

## 审计结论

罗盘 1.1 不从零设计候选学习，而是组合复用成熟项目已经验证的机制：

- LangMem：结构化抽取、插入与修订的管理流程；
- Hermes Agent：学习时机、写入审批和持久化 pending 队列；
- Mem0：新信息与已有记忆之间的动作判断；
- Graphiti：来源追踪、查重、矛盾和增量失效；
- Engram：项目范围、观察记录和冲突治理。

没有一个上游同时满足罗盘的显式激活、项目代码证据、本地 JSON、零外部运行时依赖和失败开放约束。因此 1.1 不整体引入任何上游运行时。

## 固定来源

审计日期：2026-07-30。

| 来源 | 固定 commit | 许可证 | 目标机制 |
|---|---|---|---|
| LangMem | `56d85939d80bb731bd5e237567148d817d7bfd16` | MIT | 记忆 manager、insert/patch、前台与 reflection 分层 |
| Hermes Agent | `19556db610b36e3caa666aef05f1814cf2948554` | MIT | 高价值事件回顾、pending、approve/reject、来源元数据 |
| Mem0 | `bcca72e3f0e33e8d5e6c7e7af4b4ca5b8551535f` | Apache-2.0 | 事实抽取、ADD/UPDATE/DELETE/NONE 动作判断 |
| Graphiti | `2645dee20fd71797a61e1c6177a93cccd5584574` | Apache-2.0 | episode provenance、边查重、矛盾和失效 |
| Engram | `509e6762fdd9417ff7a39d30f426a9566220eaf0` | MIT | 项目观察、关系判断、冲突和项目隔离 |

## 精确文件映射

### LangMem

上游文件：

- `src/langmem/knowledge/extraction.py`
- `src/langmem/knowledge/tools.py`
- `src/langmem/reflection.py`

借鉴：

- 先检索相关旧记录，再决定插入或修订；
- schema 驱动的结构化候选；
- memory manager 与具体存储分离；
- 前台管理工具和异步 reflection 使用同一管理契约；
- 默认关闭删除，避免模型直接破坏已有认知。

不采用：

- Python 和 LangGraph 运行时；
- Embedding 和 BaseStore；
- 后台线程或远程 reflection；
- 直接处理完整会话。

### Hermes Agent

上游文件：

- `agent/background_review.py`
- `tools/write_approval.py`
- `hermes_cli/write_approval_commands.py`
- `tests/tools/test_write_approval.py`
- `tests/run_agent/test_background_review.py`

借鉴：

- 用户纠正、工作方式和可复用技巧是高价值信号；
- 自主发现的写入先进入 pending；
- pending 记录包含原始 payload、摘要、来源和创建时间；
- approve、reject 和 list 使用稳定 ID；
- pending 写入失败时保持不落盘；
- 前台与回顾来源必须可审计。

不采用：

- 后台 review Agent；
- 周期性 nudge；
- 完整会话快照；
- Hermes Memory、Skill 和 Agent loop；
- 直接复用 Python 文件。

### Mem0

上游文件：

- `mem0/configs/prompts.py`
- `mem0/memory/main.py`

借鉴：

- 将“抽取内容”和“与现有记录比较”拆为两个阶段；
- 对每条新信息产生结构化动作；
- 重复内容返回 no-op；
- 修订动作必须指向已有记录 ID。

罗盘动作收窄为：

- `create-candidate`
- `merge-candidate`
- `mark-conflict`
- `noop`

不采用：

- AI 直接删除正式认知；
- AI 自动覆盖 active 记录；
- 向量数据库和 Embedding；
- Mem0 SDK 或服务。

### Graphiti

上游文件：

- `graphiti_core/graphiti.py`
- `graphiti_core/utils/maintenance/edge_operations.py`
- `graphiti_core/prompts/extract_edges.py`

借鉴：

- 派生认知保留产生它的事件来源；
- 精确相同事实优先走确定性快速查重；
- 矛盾使旧事实失效或待复核，不删除历史；
- 增量事件只更新受影响的认知。

不采用：

- 图数据库；
- Python、Pydantic 和 LLM provider；
- learned ontology；
- 混合向量检索；
- 自动时间推理。

### Engram

上游文件：

- `internal/store/relations.go`
- `internal/store/relations_test.go`
- `internal/mcp/mcp_conflict_loop_test.go`

借鉴：

- 所有观察和关系绑定项目；
- 冲突判断不能跨项目；
- 关系判断结果包含 reasoning；
- 冲突循环和重复处理的行为测试。

Engram 的 SQLite、FTS5、同步和云能力不进入罗盘 1.1。

## 罗盘适配决策

```text
宿主 Agent 识别事件
        ↓
结构化 CandidateProposal
        ↓
Core 隐私与契约校验
        ↓
检索同项目相关记录
        ↓
create / merge / conflict / noop
        ↓
candidate 审核
        ↓
现有事实、关系或经验记录
```

宿主 Agent 已经具备语言理解能力，因此罗盘 Core 不再嵌入第二个 LLM。Core 只实现可以确定性测试的规则。

## 代码复用状态

设计阶段没有复制或改写第三方源码，`THIRD_PARTY_NOTICES.md` 暂不新增条目。

实施阶段若移植上游函数、提示词或测试，必须：

1. 在实施任务中记录上游文件和本地文件；
2. 保留许可证要求的版权声明；
3. 更新 `THIRD_PARTY_NOTICES.md`；
4. 对提示词进行罗盘领域重写，不复制与个人助理相关的示例；
5. 证明移植后仍满足显式激活、项目隔离、失败开放和零外部运行时依赖。
