# 罗盘 1.3 可信认知维护闭环来源审计

> 状态：产品方向已确认；正式实施方案见 [`2026-07-31-compass-v1.3-trusted-knowledge-maintenance.md`](../superpowers/plans/2026-07-31-compass-v1.3-trusted-knowledge-maintenance.md)。
>
> 审计日期：2026-07-31。

## 调研问题

罗盘 1.0 已经能保存有证据的事实、关系和经验，1.1 已经能从真实使用中提出候选认知，1.2 已经能派生渐进式可视化文档并在证据变化后显示 `needs-review`。

当前缺口不是“怎样再发现更多知识”，而是：

> 当项目变化使旧认知可能过期时，怎样找到真正受影响的记录，安全地完成刷新、修订或退役，保留可审计历史，并让派生文档只更新受影响的部分。

本次调研聚焦四个问题：

1. 怎样从现有 `needs-review` 记录得到可处理的复核入口；
2. 怎样保留稳定记录身份和不可变修订历史；
3. 怎样防止基于旧版本生成的 AI 候选覆盖较新的正式认知；
4. 怎样复用 1.2 的依赖索引，把确认结果传播到渐进式文档。

## 审计结论

1.3 应定位为“可信认知维护闭环”，而不是行为场景生成器、后台代码扫描器或自动 Wiki 整理器。

```text
代码或证据发生变化
        │
        ▼
现有验证器标记 needs-review
        │
        ▼
按需派生复核队列
记录 + 原断言 + 旧/新证据 + 受影响文档
        │
        ▼
宿主 Agent 探查并提出维护候选
   ┌──────────┼──────────┐
   ▼          ▼          ▼
证据刷新     内容修订     记录退役
   └──────────┼──────────┘
              ▼
用户明确确认 + 基础版本校验
              │
        ┌─────┴─────┐
        ▼           ▼
写入新修订      保留旧修订
        │
        ▼
仅重建受影响文档区块
```

最适合罗盘的成熟机制组合是：

- MediaWiki：采用“稳定页面身份 + 每次编辑产生不可变修订 + 当前头指向最新修订”的历史模型；
- Kubernetes API：采用 `resourceVersion` 式乐观并发控制，拒绝基于旧版本的覆盖；
- Kubernetes Conditions：采用“状态、原因、说明、观察到的版本”分离表达验证结果；
- Sphinx：继续复用显式依赖、过期判断和局部重建；
- RFC 9110：将候选确认视为条件更新，基础版本不匹配时稳定返回冲突。

没有必要整体引入这些项目的运行时、数据库、watch 机制或控制器循环。罗盘 Core 只需要移植可由纯函数和行为测试表达的边界。

## 与现有实现的差距

现有 1.2 已经具备一半闭环：

| 能力 | 当前状态 | 1.3 缺口 |
| --- | --- | --- |
| 证据变化检测 | 事实和关系可进入 `needs-review` | 缺少面向修复的上下文与动作 |
| 人工重新确认边界 | 证据重新匹配也不会自动恢复 active | 缺少明确的“刷新证据”确认入口 |
| 候选学习 | 支持 create、merge、conflict、noop | `already-needs-review` 只会 noop，不能修订目标记录 |
| 记录版本号 | 事实和关系已有递增 `revision` | 更新会覆盖当前 JSON，旧内容不可回看 |
| 项目事务锁 | 修改动作已有项目级状态锁 | 候选没有携带基础版本，仍可能基于旧上下文确认 |
| 派生文档 | 已有稳定 section、来源指纹和依赖索引 | 需要把新修订作为同一 source key 的新状态传播 |
| 冲突治理 | 候选冲突不可直接确认 | “内容改变”和“并发覆盖”目前混为通用冲突 |

因此 1.3 不应重写验证器和文档系统，而应补上中间的“复核—提议—确认—留痕”层。

## 固定来源

| 来源 | 固定版本 | 许可证 | 采用层级 | 目标机制 |
| --- | --- | --- | --- | --- |
| MediaWiki | `c8af5bee551568cf8be5fda5c3b94e7427db818c` | GPL-2.0-or-later | 数据模型与行为测试 | 稳定实体身份、不可变修订、父修订链、当前头 |
| Kubernetes | `8e608f6b90eaae92055474eeddbd92784c5830df` | Apache-2.0 | 契约与行为测试 | `resourceVersion` 冲突保护、Condition、`observedGeneration` |
| Sphinx | `9af5b469df42c810c62453661c1974c0f254e674` | BSD-2-Clause | 算法与行为测试 | 显式依赖、过期集合、局部重建 |
| RFC 9110 | RFC 9110 | IETF Trust Legal Provisions | 协议语义 | `If-Match` 条件更新、防止 lost update |

固定版本只用于本次来源审计。实施阶段若复制上游源码或测试，必须重新核对具体文件、许可证头、依赖和版本差异。

## 来源一：MediaWiki 修订模型

官方资料：

- [Revision table](https://www.mediawiki.org/wiki/Manual:Revision_table)
- [Page moving](https://www.mediawiki.org/wiki/Manual:Page_moving)
- [RevisionStore API](https://doc.wikimedia.org/mediawiki-core/master/php/classMediaWiki_1_1Revision_1_1RevisionStore.html)

固定源码：

- [`includes/Revision/RevisionStore.php`](https://github.com/wikimedia/mediawiki/blob/c8af5bee551568cf8be5fda5c3b94e7427db818c/includes/Revision/RevisionStore.php)
- [`includes/Revision/RevisionRecord.php`](https://github.com/wikimedia/mediawiki/blob/c8af5bee551568cf8be5fda5c3b94e7427db818c/includes/Revision/RevisionRecord.php)
- [`includes/Page/WikiPage.php`](https://github.com/wikimedia/mediawiki/blob/c8af5bee551568cf8be5fda5c3b94e7427db818c/includes/Page/WikiPage.php)
- [`COPYING`](https://github.com/wikimedia/mediawiki/blob/c8af5bee551568cf8be5fda5c3b94e7427db818c/COPYING)

关键机制：

- 页面拥有稳定 `page_id`，标题改变时页面身份不变，修订历史继续保留；
- 每次编辑创建新的 revision，而不是覆盖历史 revision；
- `rev_parent_id` 指向前一修订；
- 页面当前状态通过 `page_latest` 指向最新 revision；
- 旧修订可以独立读取、比较和恢复。

罗盘应借鉴：

- `recordId` 表示同一个逻辑认知，修订时保持稳定；
- 每次正式维护产生新的不可变 revision；
- 当前头和历史快照分离；
- 每个 revision 记录父 revision、维护动作、确认来源和证据快照；
- 派生文档继续依赖稳定 `recordId`，不因措辞修订而产生身份漂移。

不采用：

- MediaWiki 数据库表、内容 slot、权限、用户系统和页面渲染；
- GPL 源码直接复制；
- 把 Markdown 页面本身当成权威认知；
- 完整 Wiki 编辑历史和回滚 UI。

### 对罗盘当前两种修订方式的影响

当前事实和关系在同一文件内递增 `revision`，但会覆盖旧内容；经验修订会创建新 ID，并把旧记录标为 `superseded`。

1.3 最终应统一为：

```text
稳定 recordId
    │
    ├── current head → revision 4
    │
    └── immutable revisions
          revision 1
          revision 2
          revision 3
          revision 4
```

最小实施可以先覆盖有代码证据、最容易过期的事实和关系。经验记录保持现有行为，待迁移方案明确后再统一，避免在 1.3 同时扩大三类记录的存储迁移。

## 来源二：Kubernetes 乐观并发控制

官方资料：

- [Kubernetes API Concepts：更新现有资源](https://kubernetes.io/docs/reference/using-api/api-concepts/#updates-to-existing-resources)
- [Kubernetes API Concepts：Resource Versions](https://kubernetes.io/docs/reference/using-api/api-concepts/#resource-versions)

固定源码：

- [`staging/src/k8s.io/apimachinery/pkg/apis/meta/v1/types.go`](https://github.com/kubernetes/kubernetes/blob/8e608f6b90eaae92055474eeddbd92784c5830df/staging/src/k8s.io/apimachinery/pkg/apis/meta/v1/types.go)
- [`LICENSE`](https://github.com/kubernetes/kubernetes/blob/8e608f6b90eaae92055474eeddbd92784c5830df/LICENSE)

Kubernetes 要求更新者携带读取时看到的 `resourceVersion`。如果服务器当前版本已经变化，更新被拒绝并返回冲突，避免“最后一次写入静默覆盖前一次写入”。

罗盘对应问题：

```text
任务 A 读取 record revision 3
任务 B 将 record 更新为 revision 4
任务 A 仍按旧上下文提出修订
任务 A 如果直接确认，就可能覆盖 revision 4
```

1.3 候选必须绑定：

```json
{
  "targetRecordId": "base_xxx",
  "baseRevision": 3,
  "baseFingerprint": "sha256:..."
}
```

确认时在现有项目状态锁内重新读取目标记录：

- revision 和语义指纹都匹配：允许写入新修订；
- 任一不匹配：返回稳定的 `revision_conflict`，保留候选但不写正式记录；
- Agent 重新读取当前头后，可以更新或拒绝原候选；
- 不自动重试，不让 AI 在冲突后自行覆盖。

为什么同时需要 `baseRevision` 和 `baseFingerprint`：

- `baseRevision` 提供人类可读的顺序；
- `baseFingerprint` 防止旧数据或异常写入导致版本号相同但内容不同；
- 二者共同形成轻量条件更新，不依赖数据库事务版本。

不采用：

- Kubernetes API Server、etcd、watch cache 和 controller reconciliation loop；
- 后台 list-watch；
- Server-Side Apply 的字段所有权与三方合并；
- 数字版本的跨记录排序。

## 来源三：Kubernetes Conditions

官方资料：

- [Pod Conditions](https://kubernetes.io/docs/concepts/workloads/pods/pod-condition/)

固定源码：

- [`Condition` 类型](https://github.com/kubernetes/kubernetes/blob/8e608f6b90eaae92055474eeddbd92784c5830df/staging/src/k8s.io/apimachinery/pkg/apis/meta/v1/types.go)

Condition 将以下信息分开：

- condition 类型；
- True、False 或 Unknown；
- 机器可读 reason；
- 人类可读 message；
- 状态最后变化时间；
- 生成 condition 时观察到的 generation。

这对罗盘的价值是把“记录生命周期”和“验证是否观察到当前证据”分开。

建议的最小验证条件：

```json
{
  "type": "EvidenceCurrent",
  "status": "False",
  "reason": "FileHashChanged",
  "message": "保存证据与当前文件内容不一致",
  "observedRevision": 4,
  "observedEvidenceFingerprint": "sha256:...",
  "lastTransitionAt": "..."
}
```

其中：

- lifecycle 回答“这条认知能否作为当前事实使用”；
- condition 回答“验证器观察到了什么、为什么得出这个状态”；
- `observedRevision < record.revision` 时，验证结果本身已经过时；
- 证据无法读取时使用 Unknown，而不是把“未知”误判为 False；
- reason 必须是有限枚举，message 只做人类说明。

1.3 不必立刻把现有 `verification` 完整改造成 condition 数组。最小方案可以保留字段名，并补齐 `reason`、`observedRevision` 和 `observedEvidenceFingerprint`；实施设计阶段再决定是否需要 schema migration。

## 来源四：Sphinx 增量失效

官方资料：

- [Build environment API](https://www.sphinx-doc.org/en/master/extdev/envapi.html)
- [`BuildEnvironment.get_outdated_files`](https://www.sphinx-doc.org/en/master/_modules/sphinx/environment.html)
- [`sphinx-build`](https://www.sphinx-doc.org/en/master/man/sphinx-build.html)

固定源码：

- [`sphinx/environment/__init__.py`](https://github.com/sphinx-doc/sphinx/blob/9af5b469df42c810c62453661c1974c0f254e674/sphinx/environment/__init__.py)
- [`tests/test_environment/test_environment_record_dependencies.py`](https://github.com/sphinx-doc/sphinx/blob/9af5b469df42c810c62453661c1974c0f254e674/tests/test_environment/test_environment_record_dependencies.py)
- [`LICENSE.rst`](https://github.com/sphinx-doc/sphinx/blob/9af5b469df42c810c62453661c1974c0f254e674/LICENSE.rst)

Sphinx 的关键做法是：

- 文档显式登记其依赖；
- 依赖改变、缺失或配置改变时，目标文档进入 outdated 集合；
- 只重建 added、changed 和受依赖影响的文档；
- 目标文件丢失时可以重建，而不改变权威输入。

罗盘 1.2 已经实现了相同方向的基础：

```text
record source key
      ↓
manifest.dependencies
      ↓
sectionId
      ↓
derived Markdown
```

1.3 只需要保证：

- 修订同一认知时保持 `recordId`，现有 source key 不漂移；
- revision 和语义内容进入 section 的 source projection；
- 确认维护后只让依赖该 record 的 section 指纹变化；
- 删除派生文档后仍从当前头完整重建；
- 旧 revision 仅供审计，不进入普通文档聚合。

失效传播必须遵循显式依赖，不做无边界扩散：

- 证据文件变化：直接绑定它的事实或关系进入 `needs-review`；
- 记录维护确认：依赖该记录的文档区块需要重建；
- 关系端点变化：总览和旧/新受影响模块页需要重建；
- 不能因为 A 与 B 有关系，就自动把 B 的所有认知标为过期；
- 没有显式证据或派生依赖时，不推断传播。

## 来源五：RFC 9110 条件更新语义

官方资料：

- [RFC 9110：If-Match](https://www.rfc-editor.org/rfc/rfc9110.html#name-if-match)

`If-Match` 的用途之一是防止 lost update：只有资源当前实体标签与客户端基于的实体标签一致时，状态改变请求才成立。

罗盘不是 HTTP 服务，但可以直接采用这条确定性语义：

```text
confirm(candidate)
前置条件：current(record).fingerprint == candidate.baseFingerprint
不满足：revision_conflict
满足：原子写入新 revision 和 current head
```

这比“发现冲突后让 Agent 自己判断是否继续”更可靠，也能被 Core 单元测试完全覆盖。

## 罗盘 1.3 的产品定位

### 做什么

- 用户明确启用罗盘后，按当前问题列出相关待复核认知；
- 展示旧断言、证据变化、影响范围和关联文档；
- Agent 在实际探查后提出维护候选；
- 用户选择刷新证据、修订内容或退役记录；
- Core 在确认时验证证据和基础版本；
- 写入可追溯的新修订；
- 派生文档按既有依赖局部重建。

### 不做什么

- 不后台监听代码；
- 不定期扫描仓库或完整对话；
- 不自动修订、退役或确认认知；
- 不把所有文件变化都变成任务；
- 不递归推断整个关系图都已过期；
- 不引入数据库、消息队列、向量库或独立 Wiki 服务；
- 不在目标项目写入罗盘文件；
- 不在本阶段实现行为场景、时序图或真实运行事件采集。

### 为什么现在做它

1.0–1.2 已经能“积累”和“展示”，但长期使用一定会产生旧知识。没有维护闭环，罗盘保存得越多，待复核记录越多，用户对整体文档的信任反而越低。

因此它是现有主链的缺口：

```text
真实使用
  ↓
可信认知增长       1.0 + 1.1
  ↓
渐进式可视化文档   1.2
  ↓
项目变化
  ↓
可信认知维护闭环   1.3
  └──────────────↺ 回到可信认知与文档
```

行为路径和动态视图仍有价值，但它们依赖更多可靠场景证据。先完成维护闭环，能够保证未来新增的行为认知也不会成为不可维护的历史快照。

## 建议的最小闭环

### 一、复核队列按需派生

不新增长期持久化任务队列。

复核队列由以下现有状态实时派生：

- lifecycle 为 `needs-review` 的事实和关系；
- 当前 query 或 module；
- verification issues；
- 1.2 manifest 中由 record source key 指向的受影响 section。

建议返回：

```json
{
  "recordId": "base_xxx",
  "kind": "baseline-fact",
  "revision": 3,
  "title": "...",
  "content": "...",
  "reason": "FileHashChanged",
  "evidence": [],
  "affectedSectionIds": ["overview", "module:mod_xxx"]
}
```

默认按当前问题相关性裁剪，并设置条数和字符预算。用户明确要求查看全部待复核项时再返回完整分页结果。

### 二、维护动作收窄为三种

| 动作 | 适用情况 | 正式结果 |
| --- | --- | --- |
| `refresh-evidence` | 代码变了，但原断言仍成立 | 内容不变，新证据快照，新 revision，恢复 active |
| `revise-record` | 原断言的语义已经变化 | 保持 recordId，写入新内容和证据，新 revision |
| `retire-record` | 原断言不再成立且没有替代描述 | 保持历史，current head 转为 superseded |

AI 只能提出候选，不能直接执行三种动作。

### 三、维护候选绑定目标和基础版本

候选至少需要：

```json
{
  "proposedAction": "revise-record",
  "targetRecordId": "base_xxx",
  "baseRevision": 3,
  "baseFingerprint": "sha256:...",
  "proposedContent": "...",
  "proposedEvidence": [],
  "reasoning": "..."
}
```

候选是临时提议，不是目标记录的新 revision。只有确认成功后才产生正式 revision。

### 四、确认必须是单个项目事务

确认事务中的顺序：

1. 读取候选和目标当前头；
2. 校验候选仍处于可确认状态；
3. 校验 `baseRevision` 与 `baseFingerprint`；
4. 对 refresh 或 revise 验证提议时已捕获的证据仍与当前文件一致；
5. 生成不可变 revision；
6. 更新 current head；
7. 关闭或协调相关冲突；
8. 更新模块登记；
9. 提交事务结果。

派生文档仍在用户查看时按需重建，不需要把文档写入放进认知事务。

### 五、修订历史最小存储

推荐逻辑结构：

```text
project/
├── baseline/
│   └── base_xxx.json                  current head
├── relations/
│   └── rel_xxx.json                   current head
└── revisions/
    ├── base_xxx/
    │   ├── 000001.json
    │   └── 000002.json
    └── rel_xxx/
        ├── 000001.json
        └── 000002.json
```

实施方案必须进一步解决“两个文件如何原子提交”。推荐优先扩展现有项目状态事务，先写不可变 revision，再以条件更新方式切换 current head；任何失败都不能让 current head 指向不存在的 revision。

不建议：

- 只把旧内容追加到一个不断增长的 JSON 数组；
- 每次修订创建新的逻辑 recordId；
- 依赖 Git 管理罗盘本地存储；
- 为此引入 SQLite。

## 建议的接口边界

名称在实施设计阶段可以调整，职责建议保持：

```text
get_review_queue
  输入：cwd、query、module、limit
  输出：相关 needs-review 记录与影响范围

propose_record_maintenance
  输入：目标记录、基础版本、动作、内容、证据、理由
  输出：可审核维护候选

list_record_maintenance_candidates
  输入：id、targetRecordId、status、分页
  输出：跨任务可见的维护候选

confirm_record_maintenance
  输入：candidateId
  输出：新 current head；冲突时不写入

reject_record_maintenance
  输入：candidateId
  输出：候选 rejected；正式记录不变

get_record_history
  输入：targetKind、recordId、limit
  输出：不可变 revision 摘要
```

Skill 层继续使用自然语言入口：

- “罗盘，看看哪些认知需要复核”
- “罗盘，这条事实仍然成立，只刷新证据”
- “罗盘，把这条关系修订为……”
- “罗盘，退役这条旧事实”
- “罗盘，查看这条认知的历史”

不新增必须记忆的顶层产品术语，也不在罗盘未激活时主动检查。

## 状态机建议

```text
active
  │  evidence stale
  ▼
needs-review
  │
  ├── refresh-evidence candidate ──confirm──▶ active (next free revision)
  ├── revise-record candidate ─────confirm──▶ active (next free revision)
  └── retire-record candidate ─────confirm──▶ superseded (next free revision)

任何 candidate
  ├── reject ───────────────────────────────▶ rejected candidate
  └── base mismatch ────────────────────────▶ revision_conflict
```

`revision_conflict` 是操作结果，不应直接改变目标正式记录的 lifecycle。候选可以保留为待处理状态，等待重新探查后更新或拒绝。

## 建议优先移植的行为测试

### 复核发现

1. 证据哈希变化后，直接绑定的事实进入 `needs-review`；
2. 无关事实不进入复核队列；
3. 当前 query 和 module 能裁剪复核队列；
4. 队列能返回依赖该记录的 section；
5. 队列读取失败时失败开放，不阻塞普通开发任务。

### 刷新、修订和退役

6. 原断言不变时，refresh 只更新证据和 revision；
7. revise 保持 recordId，改变内容并增加 revision；
8. retire 保留历史且退出普通召回；
9. 事实和关系的 refresh / revise 必须通过当前证据验证；
10. AI 候选不能绕过用户确认。

### 并发保护

11. 候选基础 revision 与当前头相同时可以确认；
12. 当前头已前进时返回 `revision_conflict`；
13. 版本相同但基础指纹不同也返回冲突；
14. 冲突失败不修改 current head、历史和派生清单；
15. 重复确认同一成功候选返回稳定结果，不产生两个 revision。

### 历史

16. 每次成功维护保留前一不可变 revision；
17. revision 父引用必须存在；编号允许因孤立快照跳号；
18. current head 始终指向存在的 revision；
19. 损坏的历史快照可由 doctor 报告，但不静默伪造；
20. 普通召回只返回 current head。

### 文档传播

21. 单条事实修订只重建依赖它的 section；
22. 关系端点修订会覆盖总览和旧/新模块页；
23. 未受影响 section 继续 reused；
24. 删除派生文档后可从 current head 完整重建；
25. 历史 revision 不重复出现在普通项目文档。

### 兼容和隐私

26. 旧 1.0–1.2 记录没有历史目录时可按当前头迁移；
27. 目标项目不产生罗盘文件；
28. export 能包含或明确排除历史，不产生歧义；
29. doctor 能识别孤立 revision、断裂父链和悬空 current head；
30. 罗盘未显式激活时不运行复核和维护流程。

## 实施切片建议

### Slice A：可处理的复核入口

- 从现有状态派生 review queue；
- 返回原因、证据变化和受影响 section；
- 不改变存储结构；
- 为后续切片固定输入输出契约。

### Slice B：条件维护候选

- 增加三种维护动作；
- 候选绑定目标、基础 revision 和指纹；
- 先覆盖事实与关系；
- 并发不匹配稳定返回冲突。

### Slice C：不可变修订历史

- 增加 revision 快照与 current head 约束；
- 迁移旧事实和关系；
- doctor 检查父链、孤立项和悬空头；
- export 明确历史语义。

### Slice D：确认与文档传播

- refresh、revise、retire 的确认事务；
- 冲突协调；
- 复用 1.2 source key 和局部重建；
- 端到端独立目标项目验收。

按此顺序可以先交付用户可见的复核入口，再引入存储迁移。Slice A 不要求提前冻结完整历史目录格式。

## 风险与约束

### 风险一：把“文件变了”误当成“事实错了”

文件哈希变化只证明证据快照过期，不证明断言已经改变。因此自动动作只能是标记和收集上下文，正式结论必须经过探查与确认。

### 风险二：历史和 current head 双写不一致

这是 1.3 最大的实现风险。实施前必须专门设计事务失败恢复，并以 fault injection 测试每个写入阶段。不能只依赖单文件原子 rename。

### 风险三：复核队列变成新的噪声中心

队列必须按当前问题和模块裁剪，默认只展示少量高相关项。它不是另一个待办系统，也不在每个任务收尾时强制清空。

### 风险四：维护候选和普通候选语义混乱

普通候选是“可能新增的知识”；维护候选是“针对明确 current head 的条件变更”。二者可以共享审核界面和持久化基础，但必须使用不同动作和验证规则。

### 风险五：存储迁移扩大 1.3 范围

最小闭环先覆盖事实和关系，不同时重写经验修订、冲突模型和所有导出格式。任何 schema 变化都要提供旧记录兼容读取和可重复迁移。

## 不采用的替代方案

### 全量重新扫描仓库并重建所有认知

无法保留用户确认和对话经验，也违背渐进式积累方向。

### 自动让 AI 重写所有 `needs-review`

无法保证旧上下文仍适用，会把“检测到不确定”错误升级为“自动宣布新事实”。

### 新建一个长期 review task 数据库

现有 lifecycle、verification 和文档依赖已经足以派生复核视图。额外队列会产生第二份容易漂移的状态。

### 只保留最新 JSON，不保存历史

实现简单，但无法解释认知为什么变化，也无法审计 AI 候选是否正确替换了用户已确认内容。

### 每次修订都创建新 recordId

会使关系、文档依赖、链接和用户引用持续漂移，不适合作为长期认知身份。

### 引入 Git、SQLite 或事件流平台

这些方案能提供历史或事务，但明显超出罗盘当前零外部运行时、本地 JSON 和轻量插件边界。

## 推荐决策

建议批准以下 1.3 定义进入方案阶段：

> **可信认知维护闭环：在用户显式启用罗盘时，将证据变化产生的待复核认知转化为可解释、可审核、受版本保护的刷新、修订或退役操作，保留修订历史，并让渐进式可视化文档只更新受影响部分。**

建议同时冻结以下边界：

1. 1.3 先覆盖事实和关系，经验历史统一后置；
2. 复核队列按需派生，不后台监听、不持久化第二份任务状态；
3. AI 只提议，用户明确确认；
4. 确认必须绑定基础 revision 和语义指纹；
5. recordId 保持稳定，正式维护产生不可变 revision；
6. 继续复用 1.2 的 source key、依赖索引和局部重建；
7. 行为场景与动态视图后移，不再作为当前 1.3。

## 代码复用状态

调研阶段没有复制或改写第三方源码，`THIRD_PARTY_NOTICES.md` 暂不需要更新。

实施阶段优先移植行为测试和纯函数边界，不复制框架代码。若后续移植上游实现或测试，必须：

1. 记录上游固定版本、文件与本地落点；
2. 核对许可证和版权声明；
3. 更新 `THIRD_PARTY_NOTICES.md`；
4. 证明移植后仍满足显式激活、项目隔离、失败开放和零外部运行时依赖；
5. 对 GPL 来源只复用思想和黑盒行为，不复制源码。
