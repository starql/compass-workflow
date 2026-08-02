# 罗盘 1.4 行为场景与动态视图来源审计

> 路线状态：1.3 可信认知维护闭环已经发布，本方向正式进入 1.4 方案制定。场景只描述由真实探查、测试、调试或用户确认所证明的行为路径，不声称还原 Codex 无法观察的真实运行行为。

## 调研问题

罗盘 1.2 已经能够从可信认知派生项目总览、模块认知页和静态关系骨架，1.3 已经补齐正式认知的维护与 revision 历史。1.4 要解决的不是“再增加一种 Mermaid 图”，而是：

> 把真实探查、对话、代码修改和验证中已经确认的执行过程，保存为可追溯的行为场景，并按当前理解问题派生流程或时序视图。

本次调研聚焦五个问题：

1. 静态事实和关系是否足以确定流程顺序；
2. 如何表达一次具体用例中的参与者、步骤、返回和并行；
3. 如何让动态视图继续区分 active、candidate、needs-review 和 unknown；
4. 如何复用 1.2 的稳定身份、来源指纹、依赖索引和局部重建；
5. 哪些成熟方案可以复用思路、行为测试或代码，避免从零设计。

## 审计结论

静态关系不足以可靠生成动态流程。

`Auth calls Billing` 和 `Billing writes Invoice` 只能证明关系存在，不能证明它们属于哪一个用例、发生顺序、是否并行、是否为返回消息，也不能表达同一静态关系在不同场景中的不同语义。

成熟方案的共同做法是把模型分成两层：

```text
静态认知模型
模块 / 事实 / 关系 / 证据 / 生命周期
              │
              ▼
行为场景模型
场景 / 参与者 / 有序步骤 / 来源 / 生命周期
              │
       ┌──────┴──────┐
       ▼             ▼
   时序视图       流程视图
 sequenceDiagram   flowchart
```

最合适的组合是：

- Structurizr：采用“动态视图是静态关系的有序实例”这一核心模型，以及关系存在、作用域、返回方向和顺序的行为测试；
- LikeC4：采用稳定步骤身份、嵌套 flow 的数据结构、同一动态模型可切换 diagram / sequence 表达，以及按分支裁剪视图的思路；
- Mermaid：继续作为 Codex 原生可展示的派生语法，不作为权威模型，也不引入其渲染运行时；
- D2 和 PlantUML：保留为语法与测试参照，不作为 1.4 默认输出或运行时。

1.4 的最小闭环应先交付“有证据的行为场景 + 时序视图”。流程分支、状态图、决策图和变更影响图继续后置。原因是时序视图只需要有序交互和返回方向，而完整流程图还需要可靠的条件、分支、合并、循环和异常语义。

## 固定来源

审计日期：2026-07-31。

| 来源 | 固定版本 | 许可证 | 采用层级 | 目标机制 |
| --- | --- | --- | --- | --- |
| Structurizr for Java | `5783db719d701978e3a833bd5596736e69545121` | Apache-2.0 | 模型、约束与行为测试 | 静态关系的有序实例、scope、response、parallel sequence |
| LikeC4 | `cd6d44b38cf66d4f664a8618e26b5029426f82e8` | MIT | 数据结构与行为测试 | 稳定 step path、嵌套 flow、diagram / sequence 双视图、分支裁剪 |
| Mermaid | `04f8cbfa51caa88b21a17f2840a7596a2bd4db88` | MIT | 输出语法与渲染契约 | Codex 原生时序图、流程图、循环、分支和并行语法 |
| D2 | `2446e247b6d7d5b9395a1ae8ad1e9c2641231035` | MPL-2.0 | 语法与布局测试参照 | sequence diagram 作为一等对象、顺序和分组 |
| PlantUML | `5368420955947e11ba8259324ede8fd0c663bf6b` | GPL；另有功能裁剪版本 | 产品与语法参照 | 成熟的时序图、参与者、返回、激活和分组 |

固定版本只用于本次来源审计。实施时若要复制上游代码，必须再次核对目标文件、许可证头、依赖和版本差异。

## 来源一：Structurizr Dynamic View

官方资料：

- [Dynamic View 文档](https://docs.structurizr.com/dsl/cookbook/dynamic-view/)
- [DSL Dynamic View 语言参考](https://docs.structurizr.com/dsl/language#dynamic-view)
- [Dynamic Diagram 示例](https://docs.structurizr.com/example/dynamic-diagram)
- [导出器说明](https://docs.structurizr.com/export)

上游源码：

- [`DynamicView.java`](https://github.com/structurizr/java/blob/5783db719d701978e3a833bd5596736e69545121/structurizr-core/src/main/java/com/structurizr/view/DynamicView.java)
- [`RelationshipView.java`](https://github.com/structurizr/java/blob/5783db719d701978e3a833bd5596736e69545121/structurizr-core/src/main/java/com/structurizr/view/RelationshipView.java)
- [`DynamicViewTests.java`](https://github.com/structurizr/java/blob/5783db719d701978e3a833bd5596736e69545121/structurizr-core/src/test/java/com/structurizr/view/DynamicViewTests.java)
- [`DynamicViewRelationshipParserTests.java`](https://github.com/structurizr/java/blob/5783db719d701978e3a833bd5596736e69545121/structurizr-dsl/src/test/java/com/structurizr/dsl/DynamicViewRelationshipParserTests.java)
- [Apache-2.0 License](https://github.com/structurizr/java/blob/5783db719d701978e3a833bd5596736e69545121/LICENSE)

Structurizr 的关键设计是：

- 静态模型先定义元素与关系；
- dynamic view 只选择本次用例需要的关系实例；
- 每个关系实例拥有顺序；
- 场景中的描述可以覆盖静态关系的通用描述；
- 反向步骤可以标记为 response，但仍引用原静态关系；
- view scope 限制可出现的元素粒度；
- parallel sequence 允许多个关系实例共享同一顺序。

这直接回答了罗盘的核心问题：关系记录仍然是“系统能发生什么”的权威事实，行为场景负责表达“某个具体用例如何发生”。

建议移植的行为测试：

1. 场景步骤引用不存在的静态关系时拒绝转为 active；
2. 正向关系存在时可以增加场景特定描述；
3. 反向返回复用原关系，但明确标记 response；
4. 顺序按数值而不是字符串稳定排序；
5. 同一顺序允许多个并行步骤；
6. 超出场景 scope 的参与者或关系被拒绝；
7. 同一对端存在多条静态关系时必须通过关系 ID 消除歧义。

不直接采用：

- Java 对象模型和 DSL 解析器；
- Structurizr workspace 作为第二份权威模型；
- Structurizr Local、Server 或 Export 运行时；
- 自动生成且不稳定的 view key。

## 来源二：LikeC4 Dynamic View

官方资料：

- [Dynamic Views](https://likec4.dev/dsl/views/dynamic/)
- [View Predicates](https://likec4.dev/dsl/views/predicates/)
- [Relationships](https://likec4.dev/dsl/relationships/)
- [LikeC4 仓库](https://github.com/likec4/likec4)

上游源码：

- [`view-dynamic-flow.ts`](https://github.com/likec4/likec4/blob/cd6d44b38cf66d4f664a8618e26b5029426f82e8/packages/core/src/types/view-dynamic-flow.ts)
- [`view-parsed.dynamic.ts`](https://github.com/likec4/likec4/blob/cd6d44b38cf66d4f664a8618e26b5029426f82e8/packages/core/src/types/view-parsed.dynamic.ts)
- [`computeFlow.ts`](https://github.com/likec4/likec4/blob/cd6d44b38cf66d4f664a8618e26b5029426f82e8/packages/core/src/compute-view/dynamic-view/computeFlow.ts)
- [`computeFlow.spec.ts`](https://github.com/likec4/likec4/blob/cd6d44b38cf66d4f664a8618e26b5029426f82e8/packages/core/src/compute-view/dynamic-view/computeFlow.spec.ts)
- [`step-fields.spec.ts`](https://github.com/likec4/likec4/blob/cd6d44b38cf66d4f664a8618e26b5029426f82e8/packages/core/src/compute-view/dynamic-view/__test__/step-fields.spec.ts)
- [`dynamic-view.ts`](https://github.com/likec4/likec4/blob/cd6d44b38cf66d4f664a8618e26b5029426f82e8/packages/language-server/src/validation/dynamic-view.ts)
- [MIT License](https://github.com/likec4/likec4/blob/cd6d44b38cf66d4f664a8618e26b5029426f82e8/LICENSE)

LikeC4 比 Structurizr 更接近罗盘未来的完整动态视图：

- 同一 dynamic view 支持普通 diagram 和 sequence 两种表达；
- step 使用层级路径获得确定顺序和嵌套身份；
- 支持 `loop`、`opt`、`par`、`break`、`alt`、`try/catch/finally`；
- 可以只选择某个分支，同时保留包裹它的父 flow；
- 关系或步骤可以导航到另一个更细的动态视图；
- 参与者顺序既可以由步骤推导，也可以显式指定。

需要注意，LikeC4 官方将 flow-control block 标记为 experimental。罗盘不应在第一个 1.4 薄切中一次实现全部控制结构。

建议借鉴：

- `stepId` 与展示顺序分离；
- 嵌套 flow 使用稳定父子身份；
- 同一行为场景未来可以拥有 sequence 和 flow 两种派生视图；
- 分支裁剪只改变派生视图，不改写权威场景；
- 视图之间可以用稳定 scenario ID 导航。

不直接复制：

- LikeC4 DSL、语言服务器和解析器；
- React/XyFlow/Graphviz 布局与 UI；
- `remeda`、`type-fest` 等运行时和类型依赖；
- 实验性的全部 flow-control 语法。

LikeC4 的价值主要是成熟的数据结构和行为测试，不是把其平台嵌入罗盘。

## 来源三：Mermaid

官方资料：

- [Sequence Diagram](https://mermaid.js.org/syntax/sequenceDiagram.html)
- [Flowchart](https://mermaid.js.org/syntax/flowchart.html)
- [Mermaid 仓库](https://github.com/mermaid-js/mermaid)

上游源码：

- [`sequenceDiagram.jison`](https://github.com/mermaid-js/mermaid/blob/04f8cbfa51caa88b21a17f2840a7596a2bd4db88/packages/mermaid/src/diagrams/sequence/parser/sequenceDiagram.jison)
- [`sequenceDiagram.ts`](https://github.com/mermaid-js/mermaid/blob/04f8cbfa51caa88b21a17f2840a7596a2bd4db88/packages/mermaid/src/diagrams/sequence/sequenceDiagram.ts)
- [`sequenceDiagram.spec.js`](https://github.com/mermaid-js/mermaid/blob/04f8cbfa51caa88b21a17f2840a7596a2bd4db88/packages/mermaid/src/diagrams/sequence/sequenceDiagram.spec.js)
- [`flowDiagram.spec.ts`](https://github.com/mermaid-js/mermaid/blob/04f8cbfa51caa88b21a17f2840a7596a2bd4db88/packages/mermaid/src/diagrams/flowchart/flowDiagram.spec.ts)
- [MIT License](https://github.com/mermaid-js/mermaid/blob/04f8cbfa51caa88b21a17f2840a7596a2bd4db88/LICENSE)

Mermaid 已覆盖罗盘近期需要的表达：

- participant / actor 和显式顺序；
- 同步、异步、返回、自调用；
- 自动编号；
- activation；
- `loop`、`opt`、`alt` 和 `par`；
- note；
- flowchart 的节点、边、子图和多种箭头。

Mermaid 适合作为输出层，因为：

- Codex 和 Markdown 可以直接展示；
- 1.0、1.2 已经使用 Mermaid，用户心智一致；
- 罗盘只需生成文本，不需要打包浏览器或渲染器；
- 输出可删除重建，符合派生视图定位。

Mermaid 不适合作为权威层：

- Mermaid 文本没有罗盘的 record ID、证据、lifecycle 和依赖索引；
- 手工编辑图文本会让图与可信认知分叉；
- parser 和 renderer 依赖较重，整体引入会破坏当前轻量分发边界；
- 不同宿主的 Mermaid 版本可能不同，必须使用保守语法子集。

1.4 应固定一个 Mermaid 兼容子集，并用确定性字符串测试锁定输出。首个子集只需要：

```text
sequenceDiagram
participant
actor
autonumber
->>
-)
-->>
Note over
```

`loop`、`alt` 和 `par` 等控制结构在场景模型稳定后再进入。

## 来源四：D2

官方资料：

- [Sequence Diagrams](https://d2lang.com/tour/sequence-diagrams/)
- [D2 Tour](https://d2lang.com/tour/intro/)
- [D2 仓库](https://github.com/terrastruct/d2)

上游源码：

- [`sequence_diagram.go`](https://github.com/terrastruct/d2/blob/2446e247b6d7d5b9395a1ae8ad1e9c2641231035/d2layouts/d2sequence/sequence_diagram.go)
- [`layout.go`](https://github.com/terrastruct/d2/blob/2446e247b6d7d5b9395a1ae8ad1e9c2641231035/d2layouts/d2sequence/layout.go)
- [`layout_test.go`](https://github.com/terrastruct/d2/blob/2446e247b6d7d5b9395a1ae8ad1e9c2641231035/d2layouts/d2sequence/layout_test.go)
- [MPL-2.0 License](https://github.com/terrastruct/d2/blob/2446e247b6d7d5b9395a1ae8ad1e9c2641231035/LICENSE.txt)

D2 将 sequence diagram 设计为普通 D2 对象，顺序、分组、span、note 和样式都能复用统一语言。这证明动态视图可以是同一模型的一个投影，而不必成为独立绘图平台。

不作为默认方案的原因：

- Codex Markdown 不原生渲染 D2；
- 本地生成需要额外 Go 二进制或服务；
- 罗盘当前不需要拥有 SVG 布局引擎；
- MPL-2.0 比仅输出 Mermaid 文本带来更多分发审计工作。

## 来源五：PlantUML

官方资料：

- [Sequence Diagram](https://plantuml.com/sequence-diagram)
- [Quick Start](https://plantuml.com/starting)
- [License FAQ](https://plantuml.com/faq)

PlantUML 的参与者、激活、返回、创建、销毁、并行、分支和布局能力成熟，适合作为语法能力清单和边界测试参照。

不作为默认方案的原因：

- 默认本地运行依赖 Java JAR，服务模式引入额外进程或网络；
- Codex 不原生渲染 PlantUML；
- 分发存在多许可证版本和功能差异；
- 它解决的是绘图语法与渲染，不解决罗盘的证据、可信状态和局部重建。

## 关键产品判断

### 一、行为场景必须成为结构化权威认知

如果每次查看时都让 AI 根据无序关系临时生成时序图，会产生三个问题：

1. 同一事实集合可能得到不同顺序；
2. 图中的返回、并行和条件没有可追溯来源；
3. 后续代码变化无法精确判断哪一张图已经失效。

因此行为场景不能只存在于派生 Markdown 中，也不能只是一次对话里的临时 Mermaid。

推荐新增独立的 `scenario` 权威记录，而不是把步骤塞进现有 relation 或 experience：

```json
{
  "schemaVersion": 1,
  "id": "scn_<stable-id>",
  "projectId": "prj_<id>",
  "kind": "scenario",
  "title": "用户登录并创建草稿发票",
  "content": "认证模块校验用户后调用账单模块创建草稿发票。",
  "scope": {
    "modules": ["auth", "billing"],
    "paths": ["src/auth.mjs", "src/billing.mjs"]
  },
  "authority": "ai-inferred",
  "lifecycle": "candidate",
  "evidence": [
    {
      "path": "src/auth.mjs",
      "line": 1,
      "fileHash": "sha256:..."
    }
  ],
  "participants": [
    {
      "participantId": "part_user",
      "type": "actor",
      "label": "用户"
    },
    {
      "participantId": "part_auth",
      "type": "module",
      "moduleId": "mod_auth",
      "label": "Auth"
    },
    {
      "participantId": "part_billing",
      "type": "module",
      "moduleId": "mod_billing",
      "label": "Billing"
    }
  ],
  "steps": [
    {
      "stepId": "step_create_draft",
      "position": 10,
      "relationId": "rel_<stable-id>",
      "relationRevision": 3,
      "relationFingerprint": "sha256:<dependency-fingerprint>",
      "fromParticipantId": "part_auth",
      "toParticipantId": "part_billing",
      "messageType": "sync",
      "label": "创建草稿发票",
      "evidence": [
        {
          "path": "src/auth.mjs",
          "line": 1,
          "fileHash": "sha256:..."
        }
      ]
    }
  ],
  "provenance": [],
  "verification": {
    "status": "unverified",
    "reason": "RequiresReconfirmation",
    "observedRevision": 1,
    "requiresReconfirmation": true,
    "issues": []
  },
  "sensitivity": "normal",
  "revision": 1,
  "supersedes": [],
  "createdAt": "2026-07-31T00:00:00.000Z",
  "updatedAt": "2026-07-31T00:00:00.000Z",
  "candidate": {
    "targetKind": "scenario",
    "eventType": "verified-scenario",
    "proposedAction": "create-candidate",
    "value": {
      "futureUseful": true,
      "hardToRecompute": true,
      "specific": true,
      "scoped": true
    },
    "source": {
      "type": "exploration",
      "reference": "task:<source-task-id>"
    }
  }
}
```

这只是来源调研阶段的候选形状。公共提议输入与正式态转换以 1.4 实施方案为准。

### 二、稳定步骤身份与展示顺序必须分离

LikeC4 的层级 step path 适合解析 DSL，但罗盘的场景会被多次修订。如果把 `step-01` 同时作为身份和位置，在中间插入步骤会导致后续所有 step ID 改变。

罗盘更适合：

- `stepId`：随机分配后稳定不变；
- `position`：用于确定性排序，可使用有间隔整数；
- `parentStepId`：未来表达 loop / alt / par 的父子结构；
- `branchKey`：未来表达同一控制块中的分支。

首个版本只开放稳定 `stepId + position`，暂不开放嵌套控制结构。

### 三、场景步骤必须引用关系或直接证据

推荐规则：

- active 的调用、触发、读写步骤优先引用已有 `relationId`；
- response 可以反向复用原 relation，但必须标记 `direction: response`；
- 无法对应静态关系的内部计算步骤必须带直接源码或验证证据；
- AI 推断但证据不足的步骤只能进入 candidate；
- 任一步骤的证据 stale 时，场景和派生视图进入 needs-review；
- 用户确认不能替代代码流程所需的证据。

### 四、同一场景未来可以有多种派生视图

行为场景是权威模型，图形只是投影：

```text
scenario:scn_login
├── sequence view
├── flow view
└── future impact view
```

因此不要为“流程图”和“时序图”分别保存两份步骤。

首个 1.4 版本只生成 sequence view。后续增加 flow view 时，不迁移或复制 scenario。

## 与 1.2 的集成方式

### 认知模型

扩展现有 `buildCognitiveModel`，增加：

```text
model.scenarios
module.scenarioIds
scenario.participants
scenario.steps
scenario.states
scenario.sourceRecordIds
```

场景只引用稳定 module ID、record ID 和自己的 step ID。模块显示名变化不改变场景身份。

### 派生文档

建议输出：

```text
derived/documents/
├── manifest.json
├── project-overview.md
├── modules/
│   └── <moduleId>.md
└── scenarios/
    └── <scenarioId>.md
```

稳定 section：

```text
scenario:<scenarioId>
```

场景页至少包含：

- 场景标题与可信状态；
- Mermaid 时序图；
- 有序步骤表；
- 每一步的 relation ID 或直接证据；
- stale、candidate、needs-review 和 unknown；
- 返回相关模块页的导航。

### 依赖索引

场景 section 的 `sourceKeys` 至少包含：

```text
scenario:<scenarioId>
module:<moduleId>
record:<relationId>
evidence:<relative-path>
```

重建规则：

- 场景标题、参与者、步骤或生命周期变化：只重建该场景页；
- 被引用 relation 内容、方向或 lifecycle 变化：重建依赖它的场景页；
- module label 变化：重建包含该参与者的场景页；
- 场景新增或移除：重建相关模块页中的场景导航和项目总览中的场景索引；
- 普通模块事实变化且未被场景引用：不重建场景页；
- 场景输出被篡改：只修复该场景 section；
- 删除全部派生文档后：从权威 scenario 和现有认知完整重建。

现有 document store 已经具备 section、source fingerprint、output fingerprint、dependency index、orphan 清理和安全原子写入，1.4 不需要另建增量系统。

## 交互与触发边界

### 形成候选

只在罗盘已经激活，并且当前探查实际确认了完整或高价值的交互链时提议 scenario candidate，例如：

- 追踪出跨三个模块的请求链；
- 确认一条异步消息的发布与消费；
- 验证修改前后的核心调用顺序；
- 用户纠正了一个稳定流程；
- 一次失败排查确认了主路径和错误返回路径。

以下情况不生成候选：

- 只有两条无序静态关系；
- 仅根据目录或函数名猜测；
- 临时调试步骤；
- 没有长期理解价值的局部实现细节；
- 为了让文档显得完整而补齐未知流程。

### 查看

建议增加一个明确入口：

```text
get_behavior_view(cwd, scenario?, variant?)
```

首个版本：

- `scenario` 可使用 scenario ID 或稳定标题定位；
- `variant` 固定或默认 `sequence`；
- 找不到唯一场景时返回候选列表，不猜测；
- stale review 在生成前执行；
- 返回 Markdown、sectionId、重建/复用结果和相关模块导航。

brief 可以返回有界 `scenarioHints`，但不得自动注入全部场景。

### 适时展示

只有在以下情况主动展示一次：

- 当前问题本身要求理解完整调用链；
- 新确认的场景涉及三个及以上参与者；
- 修改改变了核心行为顺序；
- 静态关系图无法表达返回、异步或时序。

普通事实修订、单个函数调用和无行为变化的修改不主动画图。

## Mermaid 时序视图建议

确定性映射：

| 场景字段 | Mermaid |
| --- | --- |
| participant | `participant <stable-alias> as <label>` |
| actor | `actor <stable-alias> as <label>` |
| sync | `->>` |
| async | `-)` |
| response | `-->>`，方向反转 |
| self | 相同 from / to participant |
| step order | 输出顺序 + `autonumber` |
| candidate / needs-review | 页面状态和步骤标签显式前缀 |

示例：

```mermaid
sequenceDiagram
    autonumber
    actor User as 用户
    participant Auth as Auth
    participant Billing as Billing
    User->>Auth: 登录
    Auth->>Billing: 创建草稿发票
    Billing-->>Auth: 返回 draft 发票
    Auth-->>User: 返回登录结果
```

渲染器必须：

- 对 participant ID、label 和 message 分别转义；
- 不把源码、密钥或完整请求体写进图；
- 使用稳定 participant alias；
- 相同输入产生字节级一致输出；
- candidate 和 needs-review 不得使用与 active 相同的无提示表达；
- Mermaid 文本生成失败时返回文本步骤表，保持失败开放。

## 方案对比

| 方案 | 模型/视图分离 | 有序关系实例 | 分支能力 | Codex 原生展示 | 额外运行时 | 罗盘适配度 |
| --- | --- | --- | --- | --- | --- | --- |
| Structurizr | 是 | 是 | 基础并行 | 否 | Java | 高，采用模型和测试 |
| LikeC4 | 是 | 是 | 丰富但部分实验性 | 否 | Node/前端栈 | 很高，采用结构和测试 |
| Mermaid | 否 | 语法中有顺序 | 丰富 | 是 | 仅生成文本时无 | 高，采用输出层 |
| D2 | 部分 | 是 | 分组与 span | 否 | Go 二进制 | 中，作为参照 |
| PlantUML | 否 | 语法中有顺序 | 成熟 | 否 | Java 或服务 | 低，作为参照 |

## 推荐的 1.4 最小闭环

### 包含

1. 新增稳定 scenario 与 step 身份；
2. 保存参与者、有序步骤、relation 引用和直接证据；
3. scenario candidate 的提议、查看、确认和拒绝；
4. active / candidate / needs-review / stale 状态传播；
5. 从 scenario 确定性生成 Mermaid `sequenceDiagram`；
6. 场景页进入 1.2 manifest、依赖索引和局部重建；
7. brief 返回少量 `scenarioHints`；
8. MCP、CLI 和 Skill 入口保持一致；
9. 真实目标项目跨任务验收。

### 不包含

- 从无序关系自动猜测完整流程；
- `loop`、`alt`、`try` 等完整控制结构；
- 通用流程编辑器；
- D2、PlantUML 或 LikeC4 运行时；
- SVG/PNG 服务；
- 全仓静态分析；
- 运行时 trace 采集；
- 后台监听；
- 状态图、决策图和变更影响图；
- 独立 Wiki UI。

## 推荐实施边界

```text
Task 0  产品契约与 schema 冻结
   ↓
Task 1  scenario store / validation / stale propagation
   ↓
Task 2  cognitive model / scenarioHints
   ↓
Task 3  deterministic sequence renderer
   ↓
人工确认真实场景视图确有理解价值
   ↓
Task 4  document store integration / incremental rebuild
   ↓
Task 5  candidate governance / adapters / Skill
   ↓
Task 6  分发门禁与跨任务验收
```

本次调研不冻结文件名和公共接口；它只冻结产品边界和上游复用方向。正式实现前仍需形成独立方案与实施计划。

## 契约级验收建议

1. 两条静态关系没有顺序证据时，不生成 active 场景；
2. 一次真实探查可以形成带证据的 scenario candidate；
3. 用户确认后，相同场景在新任务中可通过 brief 提示恢复；
4. 场景中的每一步都能回到 relation 或直接证据；
5. response 反向展示，但不虚构一条新的静态关系；
6. 修改一个步骤只重建对应场景页；
7. 修改未被场景引用的普通事实不重建场景页；
8. relation stale 会让依赖场景进入 needs-review；
9. 篡改单个场景页只修复该页；
10. 删除派生文档后能完整重建；
11. target project 中不产生罗盘文件；
12. Mermaid 不可展示时仍能返回有序步骤表；
13. 1.0、1.1、1.2 接口与行为保持兼容。

## 最终推荐

罗盘 1.4 应正式定义为：

> **行为场景与动态时序视图：把真实项目使用中确认的执行过程保存为有证据、可治理、可局部重建的场景认知，并从同一场景确定性派生时序视图。**

这条路线不是从零开始：

- 数据语义采用 Structurizr Dynamic View；
- step 和 flow 的演进路线采用 LikeC4；
- 输出采用 Mermaid；
- 增量更新直接复用罗盘 1.2 document store。

首个薄切不追求图类型数量。先证明“探查出一条真实调用链 → 保存为候选场景 → 用户确认 → 生成可追溯时序图 → 代码变化后精确失效与重建”的闭环成立，再扩展流程分支和其他视图。
