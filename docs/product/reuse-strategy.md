# 上游复用策略

## 目标

罗盘不重新实现已经被成熟项目验证过的通用能力，同时避免整体引入超出产品边界的大型系统。

## 复用优先级

```text
行为测试
> 可分离纯函数
> 数据结构和状态机
> 接口语义
> 独立薄适配代码
```

复用测试优先于复制大段业务代码。测试可以保留上游已经发现的边界问题，同时允许罗盘使用自己的数据格式和运行环境。

## 来源映射

### Engram

- remote 归一化；
- topic key；
- 去重；
- revision；
- soft delete；
- 项目隔离测试。

### agentmemory

- 删除后不召回；
- 冲突治理；
- 项目隔离；
- 数量上限和治理测试。

### Aider Repo Map

- 预算截断；
- 稳定候选排序；
- 预算不足时的选择测试。

不引入 tree-sitter、完整 PageRank 和 Python 运行时。

### codebase-memory-mcp

- 覆盖计算；
- 路径变化后的失效判断；
- 新鲜度行为测试。

不引入完整知识图谱和多语言解析器。

### Hermes Agent

- 学习事件模型；
- 候选与正式记忆分层；
- 容量边界。
- pending、approve 和 reject 状态机；
- 写入来源与审批测试。

不引入完整 Agent loop、会话系统和第三方 Memory provider。

### LangMem

- schema 驱动的结构化抽取；
- insert/patch 管理流程；
- 先检索已有记录再决定新增或修订；
- manager 与 store 分层；
- 删除默认关闭。

不引入 Python、LangGraph、Embedding、后台 reflection 和 BaseStore。

### Mem0

- 抽取与动作判断分层；
- ADD、UPDATE 和 NONE 的结构化决策；
- 重复内容 no-op；
- 修订指向已有记录 ID。

不引入 Mem0 SDK、向量数据库、云服务和直接删除正式认知。

### Graphiti

- episode provenance；
- 确定性快速查重；
- 矛盾失效但不删除历史；
- 增量更新受影响关系。

不引入图数据库、Python 运行时、Embedding 和 learned ontology。

### Matt Pocock Skills

- ADR 保存门槛；
- 不值得保存的反例；
- 人类最终确认原则。

### memsearch

- 权威源与派生索引分离；
- 内容哈希；
- 索引可重建契约。

不引入向量数据库和后台 watcher。

## 代码级复用门

每次复制或改写前必须：

1. 固定完整 commit；
2. 确认许可证覆盖目标文件；
3. 阅读精确实现和对应测试；
4. 记录上游和本地文件映射；
5. 保留必要版权和 NOTICE；
6. 更新 `THIRD_PARTY_NOTICES.md`；
7. 验证移植后仍满足罗盘边界。

## 禁止做法

- 只看 README 后凭印象重写核心算法；
- 为了“借鉴”整体引入大型框架；
- 未确认许可证就复制文件；
- 复制代码但不移植对应行为测试；
- README 宣称直接复用但没有第三方声明。

1.1 固定版本和精确文件映射见 `docs/research/compass-v1.1-source-audit.md`。
