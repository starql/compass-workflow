# 罗盘 1.4 行为场景与动态视图差距复核

## 结论

1.4 可以进入实施方案阶段，但必须把目标限定为“有证据的行为场景”，不能把静态关系临时排列成所谓真实流程。

1.2 已经提供稳定模块身份、派生文档、依赖索引和局部重建；1.3 已经提供 revision、条件确认、历史查询与中断恢复。1.4 不需要重新设计存储、候选治理或增量文档系统，主要缺口集中在场景模型、步骤证据约束和确定性时序渲染。

## 1.3 之后已经具备的基础

| 现有能力 | 1.4 复用方式 | 状态 |
| --- | --- | --- |
| 稳定 projectId | 场景按项目隔离 | 可直接复用 |
| 稳定 moduleId | participant 引用模块身份 | 可直接复用 |
| 正式 relation 与证据 | step 优先引用 relationId | 可直接复用 |
| 候选确认和软拒绝 | 场景只能候选进入、用户确认 | 复用状态机语义 |
| revision snapshot | 正式场景保留不可变历史 | 复用底层能力，扩展 kind |
| 条件确认与指纹 | 防止旧场景候选覆盖新版本 | 复用底层能力，扩展投影 |
| stale review | relation 或直接证据变化后传播 | 扩展依赖传播 |
| cognitive model | 增加 scenarios 和 module.scenarioIds | 小幅扩展 |
| section 与 manifest | 新增 `scenario:<scenarioId>` | 可直接复用 |
| source/output fingerprint | 场景页确定性重建 | 可直接复用 |
| MCP / CLI / Skill | 继续共享同一 Core | 复用适配模式 |
| doctor / export | 纳入 scenario 与 revision | 扩展现有输出 |

## 真正缺少的能力

### 1. 场景权威模型

需要新增：

- 稳定 `scenarioId`；
- participant、step 的稳定身份；
- `stepId` 与 `position` 分离；
- relation 引用、直接证据和返回方向；
- active、candidate、needs-review、superseded 生命周期；
- 场景自己的 revision、指纹和来源。

场景不是 Mermaid 文本。Mermaid 只是可删除、可重建的输出。

### 2. 证据充分性规则

每个 active step 必须满足其一：

1. 引用当前有效的正式 relation；
2. 提供直接代码、测试或验证证据。

用户确认只负责治理，不能替代代码行为证据。只有用户业务语义而没有可验证实现路径的内容保持 candidate 或 unknown。

### 3. 场景候选治理

需要支持：

- 提议场景候选；
- 相同场景查重；
- 同主题不同步骤保留冲突；
- 查看、确认和拒绝；
- 用户确认前不进入普通动态视图；
- 新任务能够找回 pending 场景候选。

现有普通候选和维护候选提供语义参考，但场景结构不同，不能把步骤压缩进普通 fact 或 relation。

### 4. 确定性时序渲染

首版只支持保守 Mermaid 子集：

- `sequenceDiagram`；
- `autonumber`；
- `actor` / `participant`；
- 同步调用、异步调用、返回和自调用；
- 有序步骤表作为文本降级。

不支持 loop、alt、par、try/catch 等控制块。

### 5. 依赖传播和局部重建

场景 section 的 source keys 至少包含：

- `scenario:<scenarioId>`；
- `module:<moduleId>`；
- `record:<relationId>`；
- `evidence:<relativePath>`。

relation、module label、场景步骤或直接证据变化时，只重建依赖场景页及必要导航。无关事实变化不得重建场景页。

### 6. 有界召回和展示

brief 只返回少量相关 `scenarioHints`。只有用户明确查看场景，或当前问题确实需要理解完整调用链时，才生成一个动态视图。

普通模块理解不自动加载所有场景；普通事实修订不主动画图。

## 仍然不能解决的问题

Codex 通常无法观察真实终端用户如何操作系统，也无法证明生产环境中的完整运行顺序。因此 1.4 只能表达：

- 代码能够证明的调用路径；
- 测试或调试实际验证的路径；
- 日志片段能够证明且不保存原始敏感日志的路径；
- 用户确认且同时有实现证据的稳定场景。

以下内容必须保持 unknown：

- 仅凭函数名猜测的流程；
- 无法确认顺序的静态关系集合；
- 未观察到的异常分支；
- 生产环境专属行为；
- 临时调试操作。

## 公共接口建议

首版只增加一个新查看入口：

- `get_behavior_view`

其余能力扩展已有接口：

- `propose_knowledge` 接受 `targetKind: "scenario"`；
- `list_candidates`、`confirm_candidate`、`reject_candidate` 治理场景候选；
- `get_project_brief` 返回 `scenarioHints`；
- `get_review_queue` 可返回失效场景；
- `propose_record_maintenance`、`confirm_record_maintenance` 支持 `scenario`；
- `get_record_history` 支持 `scenario`；
- `doctor` 与 `export` 包含场景和历史。

这样可以避免为场景复制第二套候选状态机，也不会要求用户记住多组同义工具。

公共接口在实施前仍需通过快速方案审阅冻结。

## Go / No-Go

### Go

- 不需要新的数据库或绘图运行时；
- 不需要全仓扫描或运行时 trace；
- 1.2 和 1.3 已解决文档增量与历史维护两个主要前置问题；
- 上游来源、许可证和行为测试方向已经完成审计；
- 可以通过一个真实跨模块调用链形成纵向薄切。

### No-Go 条件

出现以下任一情况时不应进入正式实现：

- 方案允许从无序 relation 自动生成 active 场景；
- 用户确认可以替代代码或验证证据；
- 场景步骤没有稳定身份；
- Mermaid 被当作权威存储；
- 需要引入 LikeC4、Structurizr、PlantUML 或 D2 运行时；
- 首版要求同时实现流程分支、状态图和影响图。

## 最终判断

1.4 具备实现条件。最小纵向闭环应是：

```text
真实探查确认调用链
→ 提议 scenario candidate
→ 用户确认
→ 保存正式 scenario revision 1
→ 新任务通过 scenarioHint 找回
→ 生成确定性时序图
→ relation 或证据变化
→ scenario needs-review
→ 用户确认修订
→ revision 2
→ 只重建该场景页
```

正式实现前只需要快速审阅公共接口、场景 schema 和 1.3 revision 扩展边界，不需要重新做来源调研。
