# 罗盘 1.4 现有实现逻辑适配图

## 目的

本文件把 1.4 方案映射到当前 1.3.0 的真实代码路径。实施时先复用既有事务、状态机和文档底座，再增加 scenario 适配；不得仅按产品概念重新实现一套平行系统。

## 当前主链

```text
MCP / CLI
  → CompassService.run
  → validateCompassAction
  → Service action
  → candidates / baseline / relations / maintenance
  → project state lock
  → current record + revision snapshot
  → cognitive model
  → document planner
  → document store
```

## 逐层适配

| 当前逻辑 | 当前限制 | 1.4 正确适配 |
| --- | --- | --- |
| `validation.mjs` | 维护 target kind 只有 fact/relation | 统一导出 record kind 枚举，schema 与 Core 共用 |
| `candidates.mjs::proposalFields` | 只接受普通字段和 relation 字段 | 为 scenario 增加独立结构校验器，不在通用分支散落 step 判断 |
| `candidates.mjs::topicKey` | relation 用端点，其余只用 title | scenario 在分配 ID 前使用冻结的 topic/equivalent 语义投影，不能仅按标题或随机 ID 查重 |
| `candidates.mjs::makeDraft` | 只复制 relation 特有字段 | 通过 kind adapter 构造 `ai-inferred/candidate` scenario draft，并由 Core 捕获 step 来源快照 |
| `candidates.mjs::recordDirectories` | 目录硬编码为 memories/baseline/relations | 增加 scenario adapter 与 `scenarios` 目录 |
| `confirmCandidateRecord` | 事实/关系要求顶层文件 evidence 后建立正式历史 | scenario 走同一事务和 revision 入口，但使用逐 step 专用验证器，允许 relation-only 场景顶层 evidence 为空 |
| `revision-store.mjs::RECORD_KINDS` | 只允许 fact/relation | 增加 scenario，并使用显式 kind→current directory 映射 |
| `revision-store.mjs::currentDirectoryName` | 非 fact 一律映射 relations | 必须改为三类显式映射，禁止默认落入 relations |
| `service.mjs::findCurrentRecord` | fact 之外一律查询 relations | 改为 record kind adapter，scenario 查询 scenarios |
| `service.mjs::recordModuleReferences` | 只读 scope/from/to | scenario 还需读取 participant.moduleId 对应的 module key/identity |
| `maintenance-candidates.mjs::TARGET_KINDS` | 只允许 fact/relation | 增加 scenario adapter |
| `maintenance-candidates.mjs::baseProposedState` | 只复制 relation 特有字段 | scenario 必须复制 participants/steps 与依赖快照 |
| `normalizeProposedState` | revise 只有 fact/relation 字段表 | scenario refresh 使用全量 stepEvidence，revise 使用显式 existing ID/new key，不扩大通用 fact 字段表 |
| `baseline/relations review` | 只检查记录自身 evidence | scenario review 同时检查 direct evidence 与 relation 依赖 |
| `review-queue.mjs` | 输入来自 fact/relation | 接受统一 review item，但不在 builder 内读取文件 |
| `buildCognitiveModel` | 输入固定为 baseline/relations/memories | 增加 scenarios，并派生 module.scenarioIds |
| `planProjectDocuments` | 只有 overview/module sections | 增加 scenario section；继续使用现有 sourceKeys |
| `document-store.mjs` | section 机制已通用 | 不改事务模型，只增加安全的 scenarios 输出子目录 |
| `brief` | reviewHints 来自 fact/relation | 增加独立有界 scenarioHints，不注入完整步骤 |
| `doctor/export` | 只认识现有 current 和 revision kinds | 使用统一 kind adapter 遍历 scenario |

## 必须先做的内部收口

1. 建立统一 record kind adapter：

```text
kind
→ current directory
→ list/read/write current
→ module references
→ candidate normalization
→ maintenance normalization
→ verification
```

2. 现有 fact/relation 行为先通过 adapter 保持原样，再接入 scenario。
3. adapter 是内部实现，不新增公共抽象层或外部依赖。
4. 不能用“非 fact 就是 relation”的默认分支。
5. 不能在 `service.mjs`、`candidates.mjs`、`maintenance-candidates.mjs` 各复制一份 scenario schema。

## 复用边界

### 可直接复用

- project identity；
- state lock；
- atomic JSON；
- evidence 路径安全与 hash；
- candidate 状态语义；
- revision snapshot、条件提交与恢复；
- manifest、sourceKeys、output fingerprint；
- MCP/CLI 结果信封。

### 只能复用机制，不能直接复用分支

- candidate topic 与 draft；
- current record 路由；
- maintenance proposedState；
- stale review；
- module references；
- cognitive model 聚合；
- document planner。

### 需要新增

- scenario schema；
- participant/step 身份；
- relation dependency snapshot；
- scenario verification；
- sequence renderer；
- scenario hints 与 behavior view。

## 实施顺序修正

原方案不能先单独添加 scenario store，再分别修改各入口。正确顺序是：

```text
现有 record kind 路由收口
→ fact/relation 兼容测试
→ scenario schema/store
→ candidate adapter
→ revision/maintenance adapter
→ verification propagation
→ cognitive model/documents
→ MCP/CLI/Skill
```

这样可以先消除当前代码中“二选一”的隐含假设，再加入第三种正式记录，降低把 scenario 写入 relations 目录或走错校验分支的风险。
