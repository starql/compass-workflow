# 渐进式可视化文档

## 职责

把真实项目使用中已经保存的事实、关系、经验、候选、冲突和覆盖观察，确定性派生为：

- 项目认知总览；
- 稳定模块认知页；
- Mermaid 模块骨架与跨模块关系；
- brief 中有界的 `documentHints`。

派生 Markdown 不是权威事实，删除后必须能够完整重建。

## 输入

- `profile.json` 中的项目画像、模块身份和 coverage；
- baseline、relations、memories 与 conflicts；
- stale evidence review 的当前结果。

## 输出

```text
derived/documents/
├── manifest.json
├── project-overview.md
└── modules/
    └── <moduleId>.md
```

manifest 保存 section 的来源指纹、输出指纹、依赖索引和待重试删除项。输出只写入 `COMPASS_HOME`，不进入目标项目。

## 核心契约

- module ID 持久稳定；显式改名只更新 key、label 和 aliases。
- 项目总览展示模块骨架、跨模块关系、可信状态、历史观察范围和未知区域。
- 模块页区分 active、candidate、needs-review、有效 open conflict 和 unknown。
- source fingerprint 未变化且输出哈希匹配时复用 section。
- 输出缺失或被篡改时只重建对应 section。
- 关系影响范围取 `scope.modules ∪ from.module ∪ to.module` 的新旧并集。
- 整个权威快照、stale review、生成和 manifest 发布受同一 project state lock 保护。
- canonical project/documents root、`lstat` 和 `realpath` 共同阻止符号链接与路径逃逸。
- 正式记录经维护确认后，依据 recordId 的依赖索引标记受影响 section；下次读取文档时再局部重建，不后台生成。

## 交互边界

- 普通项目或模块理解使用 `get_project_document`。
- 只有用户明确要求关系地图时使用旧 `get_project_map`。
- 新任务先通过 brief 的 `documentHints` 定位最多一个相关模块页，不自动注入全部文档。
- Skill 同一任务最多主动展示一次文档；用户明确查看不受此限制。

## 不负责

- 全仓扫描与一次性 Wiki；
- 后台 watcher、Stop hook 和完整对话保存；
- 手工编辑派生 Markdown；
- 时序图、状态图、决策图和变更影响图。
