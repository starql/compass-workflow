# 罗盘 1.2 项目认知骨架与渐进文档来源审计

## 调研问题

罗盘 1.2 要解决的不是“一次扫描仓库并生成一份架构文档”，而是：

> 将 1.0 的可信项目认知和 1.1 在真实使用中产生的候选认知，逐步组织成可追溯、可局部更新的项目整体可视化文档。

本次调研聚焦四个问题：

1. 如何定义对人有用的项目认知骨架，而不是照搬目录树；
2. 如何让同一份可信模型派生项目总览、模块页和关系图；
3. 如何明确展示已知、待复核、候选和未知区域；
4. 如何只重建受认知变化影响的文档区块。

## 审计结论

没有一个成熟项目与罗盘的目标完全一致。最合适的方案是组合复用已经被验证的机制：

- CodeAlmanac：提供“代码与 Agent 使用过程共同生长为 Wiki”的直接产品参照；
- C4：提供由粗到细的认知层级，并明确“组件不等于目录或包”；
- Structurizr：提供“模型、视图、文档分离”的核心架构；
- Backstage Software Catalog：提供稳定实体引用、关系和处理状态表达；
- Sphinx：提供依赖记录、过期判断和局部重建机制；
- Aider Repo Map：仅保留相关性排序和输出预算思路，留给后续大项目裁剪。

```text
现有 profile + 事实 + 关系 + 经验
                 │
                 ▼
        项目认知模型（权威输入）
        模块 / 关系 / 证据 / 状态
                 │
                 ▼
       文档清单与依赖索引（派生）
      recordId → sectionId → output
                 │
          ┌──────┴──────┐
          ▼             ▼
     项目整体总览      模块认知页
   模块图 / 覆盖图   事实 / 关系 / 未知
          └──────┬──────┘
                 ▼
       只重建受变化影响的区块
```

这套组合不要求引入任何上游运行时，符合罗盘现有的本地 JSON、零外部运行时依赖、显式激活、失败开放和不修改目标项目约束。

## 固定来源

审计日期：2026-07-30。

| 来源 | 固定版本 | 许可证 | 采用层级 | 目标机制 |
|---|---|---|---|---|
| CodeAlmanac | `0f153501f40a6596fe7c47dc6198eda149363135` | Apache-2.0 | 产品、数据结构与行为测试 | 对话与代码驱动的 Living Wiki、来源、页面身份、主题图、验证 |
| C4 Model | 2026-07-30 官网内容 | CC BY 4.0 | 概念 | 项目认知层级、组件边界 |
| Structurizr | `9ff16634c3b8574584262ae8545510bbb1d1b4bd` | Apache-2.0 | 架构与行为测试 | 模型、视图、文档分离 |
| Backstage | `e370956e7028d515883d95a47c47de846a356886` | Apache-2.0 | 数据结构与行为测试 | 稳定实体引用、关系、状态 |
| Sphinx | `9af5b469df42c810c62453661c1974c0f254e674` | BSD-2-Clause | 算法与行为测试 | 依赖跟踪、过期判断、局部重建 |
| Aider | `5dc9490bb35f9729ef2c95d00a19ccd30c26339c` | Apache-2.0 | 后续思路 | 相关性排序、Token 预算 |

## 来源一：CodeAlmanac

项目资料：

- [CodeAlmanac 仓库](https://github.com/AlmanacCode/codealmanac)
- [`README.md`](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/README.md)
- [Wiki Architecture](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/almanac/architecture/wiki/README.md)
- [Page Identity](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/almanac/architecture/wiki/page-identity.md)
- [Topics DAG](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/almanac/architecture/wiki/topics-dag.md)
- [Health and Validation](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/almanac/architecture/wiki/health-and-validation.md)
- [Frontmatter and Sources](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/almanac/reference/page-format/frontmatter-and-sources.md)

上游文件：

- [`services/wiki/paths.py`](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/src/codealmanac/services/wiki/paths.py)
- [`services/wiki/documents.py`](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/src/codealmanac/services/wiki/documents.py)
- [`services/wiki/frontmatter.py`](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/src/codealmanac/services/wiki/frontmatter.py)
- [`services/topics/graph.py`](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/src/codealmanac/services/topics/graph.py)
- [`services/index/projection.py`](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/src/codealmanac/services/index/projection.py)
- [`tests/test_wiki_parsing.py`](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/tests/test_wiki_parsing.py)
- [`tests/test_topics_health.py`](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/tests/test_topics_health.py)
- [`tests/test_validate.py`](https://github.com/AlmanacCode/codealmanac/blob/0f153501f40a6596fe7c47dc6198eda149363135/tests/test_validate.py)

它是本次调研中与罗盘最终方向最接近的开源项目：

- Wiki 同时吸收代码、Git、PR、网页和 Agent 对话中的长期知识；
- 目标内容包括决策、流程、不变量、历史问题和跨服务关系，而不只是代码结构；
- 页面使用稳定身份，标题变化不会改变页面身份；
- 文件夹树之外还有独立的主题 DAG，避免“目录就是知识结构”；
- 页面带结构化来源并在正文中引用，验证器检查缺失来源、未使用来源和坏链接；
- Markdown 是权威源，SQLite 索引是可重建的派生读模型；
- 无持久价值时允许 no-op。

这些机制直接证明了“项目文档应随着 Agent 的真实使用持续生长”不是罗盘独有的设想，而是正在形成的产品方向。

罗盘应借鉴：

- 稳定页面/区块身份；
- 来源元数据与正文事实之间的引用校验；
- 认知主题图独立于文件目录；
- 权威内容与派生索引分离；
- 生成后执行结构、来源和链接验证；
- 没有新认知时不改写文档。

罗盘不应照搬：

- 定时扫描本地 Codex 或 Claude 完整对话；
- 后台 `launchd`、自动更新和周期性 Wiki 整理；
- Agent 直接改写仓库内 Markdown；
- 将目标项目 Git review 作为认知可信度的唯一治理；
- Python、SQLite 和 Agent harness 运行时；
- 把页面 Markdown 本身作为罗盘事实的权威来源。

CodeAlmanac 以“Agent 维护的 Wiki”为中心，罗盘以“有权威、生命周期和证据状态的项目认知”为中心。罗盘的文档必须由可信认知派生，候选、待复核和未知不能在改写 Markdown 时被抹平。

## 来源二：C4 Model

官方资料：

- [C4 抽象层级](https://c4model.com/abstractions)
- [C4 Component 定义](https://c4model.com/abstractions/component)
- [C4 官网及许可说明](https://c4model.com/)

借鉴：

- 从项目整体逐步下钻到可独立理解的模块，再落到代码证据；
- 先建立人类可理解的抽象，再选择图形表达；
- 模块应代表一组职责和关系，不能仅由目录、包或语言模块机械决定；
- 不同问题使用不同粒度的视图，不要求一张图承载所有信息。

罗盘适配：

```text
C4 软件系统       → 罗盘当前项目
C4 Container      → 可独立运行或承担主要职责的项目模块
C4 Component      → 模块内的重要职责单元
C4 Code           → 事实和关系绑定的文件证据
```

这不是严格复刻 C4。罗盘 1.2 只需要“项目 → 模块 → 证据”的最小层级，动态流程、部署视图和更细组件留给后续版本。

不采用：

- 根据文件夹自动宣布架构组件；
- 一次性生成完整 C4 图；
- 强制用户学习 C4 术语；
- 将 C4 图当作项目事实的权威来源。

## 来源三：Structurizr

上游文件：

- [`Workspace.java`](https://github.com/structurizr/structurizr/blob/9ff16634c3b8574584262ae8545510bbb1d1b4bd/structurizr-core/src/main/java/com/structurizr/Workspace.java)
- [`ViewSet.java`](https://github.com/structurizr/structurizr/blob/9ff16634c3b8574584262ae8545510bbb1d1b4bd/structurizr-core/src/main/java/com/structurizr/view/ViewSet.java)
- [`View.java`](https://github.com/structurizr/structurizr/blob/9ff16634c3b8574584262ae8545510bbb1d1b4bd/structurizr-core/src/main/java/com/structurizr/view/View.java)
- [`Documentation.java`](https://github.com/structurizr/structurizr/blob/9ff16634c3b8574584262ae8545510bbb1d1b4bd/structurizr-core/src/main/java/com/structurizr/documentation/Documentation.java)
- [`Section.java`](https://github.com/structurizr/structurizr/blob/9ff16634c3b8574584262ae8545510bbb1d1b4bd/structurizr-core/src/main/java/com/structurizr/documentation/Section.java)
- [`WorkspaceTests.java`](https://github.com/structurizr/structurizr/blob/9ff16634c3b8574584262ae8545510bbb1d1b4bd/structurizr-core/src/test/java/com/structurizr/WorkspaceTests.java)
- [`ViewSetTests.java`](https://github.com/structurizr/structurizr/blob/9ff16634c3b8574584262ae8545510bbb1d1b4bd/structurizr-core/src/test/java/com/structurizr/view/ViewSetTests.java)
- [`DocumentationTests.java`](https://github.com/structurizr/structurizr/blob/9ff16634c3b8574584262ae8545510bbb1d1b4bd/structurizr-core/src/test/java/com/structurizr/documentation/DocumentationTests.java)

借鉴：

- 一个 workspace 同时容纳模型、多个视图和文档，但三者职责分离；
- 模型描述元素和关系，视图只选择如何展示它们；
- 文档由有序 section 组成，可以嵌入从同一模型派生的图；
- 视图具有稳定 key，使其可以被持续更新和引用；
- 删除派生视图不影响模型，可以随时重建。

罗盘适配：

```text
Structurizr Model          → 罗盘正式事实、关系和项目画像
Structurizr ViewSet        → 罗盘派生的项目总览、模块图、后续流程图
Structurizr Documentation  → 罗盘渐进式项目文档
Structurizr View key       → 罗盘稳定 viewId / sectionId
```

这是 1.2 最重要的架构来源。罗盘当前 `derived/views` 已具备“视图可重建”的雏形，1.2 应把它提升为明确的模型—文档映射，而不是继续为每一种图单独拼接 Markdown。

不采用：

- Java 运行时；
- Structurizr DSL、Server、UI 和云服务；
- 将模型复制为另一套权威数据；
- 一开始实现全部 C4、动态和部署视图。

## 来源四：Backstage Software Catalog

官方资料：

- [Software Catalog](https://backstage.io/docs/features/software-catalog/)
- [创建 Catalog Graph](https://backstage.io/docs/features/software-catalog/creating-the-catalog-graph/)
- [System Model](https://backstage.io/docs/features/software-catalog/system-model/)
- [Entity References](https://backstage.io/docs/features/software-catalog/references/)
- [Descriptor Format](https://backstage.io/docs/features/software-catalog/descriptor-format/)

上游文件：

- [`Entity.ts`](https://github.com/backstage/backstage/blob/e370956e7028d515883d95a47c47de846a356886/packages/catalog-model/src/entity/Entity.ts)
- [`EntityStatus.ts`](https://github.com/backstage/backstage/blob/e370956e7028d515883d95a47c47de846a356886/packages/catalog-model/src/entity/EntityStatus.ts)
- [`ref.ts`](https://github.com/backstage/backstage/blob/e370956e7028d515883d95a47c47de846a356886/packages/catalog-model/src/entity/ref.ts)
- [`relations.ts`](https://github.com/backstage/backstage/blob/e370956e7028d515883d95a47c47de846a356886/packages/catalog-model/src/kinds/relations.ts)
- [`ref.test.ts`](https://github.com/backstage/backstage/blob/e370956e7028d515883d95a47c47de846a356886/packages/catalog-model/src/entity/ref.test.ts)

借鉴：

- 使用稳定引用连接实体，显示名称变化不破坏关系；
- 元数据、类型特有内容、关系和处理状态分层；
- 状态由处理过程派生，使用类型、级别和人类可读信息表达；
- Catalog Graph 代表团队理解系统所需的心智模型，不追求穷举所有基础设施；
- System/Component 等抽象用于隐藏不必要的实现细节。

罗盘适配：

- 模块使用稳定 `moduleId`，名称只是展示字段；
- 文档 section 通过记录 ID 和模块 ID 引用来源，不复制事实正文作为权威数据；
- `active`、`candidate`、`needs-review` 和 `unknown` 必须在视图中可区分；
- 生成错误、缺少证据和未知区域属于派生状态，不能伪装成已确认事实。

不采用：

- Backstage 数据库、Catalog Processor、插件 UI 和权限系统；
- 向目标仓库写入 `catalog-info.yaml`；
- 所有者、组织、API 和资源目录等企业服务目录模型；
- 用“录入了多少实体”替代真实的认知覆盖。

## 来源五：Sphinx

官方资料：

- [`sphinx-build` 增量构建行为](https://www.sphinx-doc.org/en/master/man/sphinx-build.html)
- [Builder API](https://www.sphinx-doc.org/en/master/extdev/builderapi.html)
- [Build Environment API](https://www.sphinx-doc.org/en/master/extdev/envapi.html)

上游文件：

- [`sphinx/builders/__init__.py`](https://github.com/sphinx-doc/sphinx/blob/9af5b469df42c810c62453661c1974c0f254e674/sphinx/builders/__init__.py)
- [`sphinx/environment/__init__.py`](https://github.com/sphinx-doc/sphinx/blob/9af5b469df42c810c62453661c1974c0f254e674/sphinx/environment/__init__.py)
- [`dependencies.py`](https://github.com/sphinx-doc/sphinx/blob/9af5b469df42c810c62453661c1974c0f254e674/sphinx/environment/collectors/dependencies.py)
- [`test_incremental_reading.py`](https://github.com/sphinx-doc/sphinx/blob/9af5b469df42c810c62453661c1974c0f254e674/tests/test_builders/test_incremental_reading.py)
- [`test_environment_record_dependencies.py`](https://github.com/sphinx-doc/sphinx/blob/9af5b469df42c810c62453661c1974c0f254e674/tests/test_environment/test_environment_record_dependencies.py)

借鉴：

- 持久保存“输出依赖哪些输入”；
- 输入未变化时复用已有输出；
- 输入变化后先计算过期文档集合，再只读写受影响部分；
- 一个文档变化可以通过依赖关系使上层目录或引用方失效；
- 依赖索引是派生数据，损坏后可以重建。

罗盘适配：

```text
Sphinx source document       → 罗盘事实、关系、profile 字段
Sphinx dependency            → recordId / profile 字段到 sectionId 的映射
Sphinx outdated docs         → 受影响的文档区块集合
Sphinx cached environment    → derived/document-index.json
```

不采用：

- Python、Docutils 和 Sphinx 构建运行时；
- reStructuredText、主题、扩展系统和静态站点生成；
- 通过文件修改时间判断认知是否变化；
- API 文档 coverage 百分比。

罗盘已有 `sourceFingerprint` 可以继续复用，但 1.2 需要从“整张视图一个指纹”推进到“每个 section 一组依赖和一个指纹”。

## 来源六：Aider Repo Map

官方资料：

- [Repository map](https://aider.chat/docs/repomap.html)

上游文件：

- [`aider/repomap.py`](https://github.com/aider-ai/aider/blob/5dc9490bb35f9729ef2c95d00a19ccd30c26339c/aider/repomap.py)
- [`tests/basic/test_repomap.py`](https://github.com/aider-ai/aider/blob/5dc9490bb35f9729ef2c95d00a19ccd30c26339c/tests/basic/test_repomap.py)

可以留给后续版本借鉴：

- 在给定输出预算内选择最相关的节点；
- 排序结果稳定；
- 用户当前提到的文件和标识符提高相关性；
- 大项目不能把全部细节塞进一张图或一次召回。

1.2 暂不采用：

- Tree-sitter 全仓解析；
- NetworkX 和 PageRank；
- 每次生成前构建完整文件依赖图；
- Python 运行时；
- 把代码符号图直接当作项目认知骨架。

Aider 解决的是“在有限上下文里展示哪些代码”，不是“哪些认知已经可信、哪些区域仍未知”。它不是 1.2 的中心依赖。

## 产品参照：Google Code Wiki

[Google Code Wiki 的官方介绍](https://developers.googleblog.com/en/introducing-code-wiki-accelerating-your-code-understanding/)描述了持续更新的结构化 Wiki、代码链接，以及自动生成架构图、类图和时序图。这说明“可视化、可导航、与代码保持同步的项目文档”有明确产品价值。

但官方方案强调扫描完整代码库并在代码变化后重新生成文档。罗盘的核心差异是：

```text
Google Code Wiki：代码当前是什么 → 生成当前代码 Wiki
罗盘：使用中确认了什么 → 可信认知生长 → 渐进式可视化文档
```

所以它适合作为最终阅读体验和图形类型的产品参照，不适合作为 1.2 的可信输入、增量学习和治理模型来源。

## 1.2 推荐的最小模型

1.2 不应立即新增一套与现有记录竞争的权威存储。最小实现可以继续以 `profile.json`、正式事实、关系和经验为权威输入，只新增可重建的派生模型。

### 派生模块

```text
CognitiveModule
├── moduleId       稳定标识，不依赖显示名称
├── label          展示名称
├── recordIds      支撑该模块的正式或待复核记录
├── relationIds    与该模块相关的关系
├── evidencePaths  已观察到的证据路径
├── states         active / candidate / needs-review
└── unknowns       当前明确记录的未知点
```

模块候选来源按可信度排序：

1. `profile.modules` 中的显式模块；
2. 已确认记录的 `scope.modules`；
3. 已确认关系端点的 `module`；
4. 候选记录只作为候选模块提示，不直接进入正式骨架；
5. 文件夹名称不能单独创建正式模块。

### 派生文档清单

```text
DocumentManifest
└── sections[]
    ├── sectionId
    ├── type          overview / module / relations / unknowns
    ├── moduleId
    ├── recordIds
    ├── profileFields
    ├── sourceFingerprint
    ├── outputPath
    └── generatedAt
```

`sectionId` 必须稳定。记录标题、模块显示名或输出顺序变化时，不应让同一认知区块获得新身份。

### 覆盖表达

1.2 不应先做一个看似精确的“覆盖率百分比”，因为当前没有可信的完整项目分母。应使用可解释的覆盖切片：

- 已确认：有 active 事实或关系且证据有效；
- 待复核：证据已经 stale；
- 候选：来自使用事件但尚未确认；
- 未知：profile 已明确记录但尚无可信认知；
- 未观察：不在当前已知范围内，不对其完整性作声明。

## 1.2 推荐输出

最小闭环只生成两类文档：

### 项目整体总览

- 项目摘要；
- 模块骨架图；
- 跨模块关系；
- 各模块的认知状态；
- 已知覆盖与未知区域；
- 到模块页的稳定链接。

### 模块认知页

- 当前已知职责；
- 模块相关事实；
- 模块内外关系；
- 文件证据；
- 候选和待复核内容；
- 当前未知点。

流程图、时序图、状态图、决策图和变更影响图属于下一阶段。1.2 先确保它们未来可以共享同一认知模型和依赖索引。

## 增量重建规则

```text
记录或 profile 发生变化
          ↓
计算 changed source keys
          ↓
由依赖索引查找 sectionIds
          ↓
重算对应 section 指纹
          ↓
指纹不同才重新渲染
          ↓
更新总览中受影响的链接或状态
```

建议的确定性规则：

- 事实正文、状态、证据或 revision 变化，只影响引用该记录的 section；
- 关系变化，影响关系两端模块页和项目总览；
- 模块名称变化，不改变 `moduleId`，但重建该模块页和总览；
- unknowns 变化，重建对应模块的未知区块和项目总览；
- 输出文件丢失，即使指纹相同也必须重建；
- 派生索引损坏时，从现有权威记录重建，不能阻塞正常开发。

## 明确排除

1.2 不做：

- 一次性全仓扫描并宣布“文档已完成”；
- 完整代码知识图谱；
- 后台 watcher 或 Stop hook；
- 自动将候选提升为正式认知；
- 把整个对话保存为项目知识；
- 向目标项目写入 Markdown、YAML 或构建产物；
- 引入 Backstage、Structurizr、Sphinx、Aider 的运行时；
- 为了图更丰富而生成没有事实来源的节点或关系；
- 仅凭目录结构推断架构；
- 用无法证明分母的百分比表达完整性。

## 代码复用状态

本次调研没有复制或改写第三方源码，`THIRD_PARTY_NOTICES.md` 暂不新增条目。

实施阶段优先移植行为测试和纯函数边界，不复制框架代码。若后续移植上游实现或测试，必须：

1. 记录固定 commit、上游文件和本地文件映射；
2. 保留许可证要求的版权与许可文本；
3. 更新 `THIRD_PARTY_NOTICES.md`；
4. 证明实现仍保持本地 JSON、零外部运行时依赖和失败开放；
5. 证明生成内容可以追溯到罗盘权威记录。

## 最终建议

1.2 的名称建议为：

> 渐进式可视化文档底座：项目认知骨架与覆盖

最小交付顺序：

1. 从现有 profile、事实和关系构建派生模块骨架；
2. 建立稳定 `sectionId` 和记录到 section 的依赖索引；
3. 生成项目整体总览和模块认知页；
4. 展示 active、candidate、needs-review 和 unknown；
5. 验证单条记录变化只重建受影响区块；
6. 验证删除全部派生文件后可以完整重建。

这样，1.0 提供可信认知，1.1 让认知随着使用继续增长，1.2 才第一次把这些认知组织成会持续生长的项目整体可视化文档。
