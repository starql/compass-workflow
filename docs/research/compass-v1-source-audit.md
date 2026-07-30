# 罗盘 1.0 来源审计

本文记录罗盘 1.0 设计借鉴的公开项目。当前实现只借鉴机制与测试边界，没有直接复制第三方源码；若后续复制或改写代码，必须先在 `THIRD_PARTY_NOTICES.md` 登记固定版本与许可证。

| 来源 | 仓库与主页 | 固定版本 | 许可证 | 借鉴机制 | 直接复用 | 改写与不采用 |
|---|---|---|---|---|---|---|
| Hermes Agent | https://github.com/NousResearch/hermes-agent | 实施前重新审计 | 待固定版本确认 | 自动学习事件、冷热分层 | 无 | 只借鉴保存时机，不引入其运行时 |
| Engram | https://github.com/Gentleman-Programming/engram | 实施前重新审计 | 待固定版本确认 | 项目 topic key、修订、软删除、冲突 | 无 | 用 JSON 文件实现，不引入数据库 |
| memsearch | https://github.com/zilliztech/memsearch | 实施前重新审计 | 待固定版本确认 | 人类可读权威源、派生索引 | 无 | MVP 不引入向量检索 |
| agentmemory | https://github.com/bananaml/agentmemory | 实施前重新审计 | 待固定版本确认 | 来源、可信状态、审计 | 无 | 不实现强化与衰减模型 |
| Matt Pocock Skills | https://github.com/mattpocock/skills | 实施前重新审计 | 待固定版本确认 | ADR 保存门槛、懒初始化 | 无 | 仅转化为 Skill 策略 |
| codebase-memory-mcp | https://github.com/DeusData/codebase-memory-mcp | 实施前重新审计 | 待固定版本确认 | 覆盖与新鲜度 | 无 | 不打包其图谱运行时 |
| Aider Repo Map | https://aider.chat/docs/repomap.html | 实施前重新审计 | 待固定版本确认 | 相关性排序、Token 预算 | 无 | 使用可解释固定权重，不复制算法 |

## 机制映射

```text
项目身份与 topic key       → Engram
记录修订、软删除与冲突     → Engram / agentmemory
人类可读权威源与派生索引   → memsearch
自动学习事件与冷热分层     → Hermes
ADR 保存门槛              → Matt Pocock Skills
有界召回与相关性预算       → Aider Repo Map
基线覆盖与新鲜度           → codebase-memory-mcp
```

项目身份归一化、文件路径、安全写入和 CLI/MCP 适配器属于罗盘的薄胶水实现。它们不声称来自上述项目。
