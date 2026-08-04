# 罗盘产品文档

- 文档状态：1.0、1.1、1.2、1.3 已发布；1.4 已完成实现、待发布；1.5 分级可信自动沉淀实现中
- 目标版本：1.5 分级可信自动沉淀
- 更新日期：2026-07-31

罗盘是显式调用的项目认知连续性插件。Codex 负责完成当前任务，罗盘负责让 Codex 在不同任务之间继续理解同一个项目。

本目录是罗盘新方向的产品权威入口，不用单个大文档同时承载产品、架构、模块和实施计划。

## 阅读顺序

1. [产品定义与边界](product-definition.md)
2. [用户交互](interaction.md)
3. [项目认知模型](knowledge-model.md)
4. [数据、隐私与失败边界](data-privacy.md)
5. [模块总览](modules/README.md)
6. [上游复用策略](reuse-strategy.md)
7. [版本路线图](roadmap.md)
8. [需求与发布门槛](requirements.md)
9. [风险与成功指标](risks-and-metrics.md)
10. [当前技术原型处理](prototype.md)
11. [1.1 候选学习来源审计](../research/compass-v1.1-source-audit.md)
12. [1.1 候选学习实施方案](../superpowers/plans/2026-07-30-compass-v1.1-candidate-learning.md)
13. [1.2 项目认知骨架与渐进文档来源审计](../research/compass-v1.2-cognitive-skeleton-source-audit.md)
14. [1.2 渐进式可视化文档底座实施方案](../superpowers/plans/2026-07-30-compass-v1.2-progressive-visual-docs.md)
15. [1.3 可信认知维护来源审计](../research/compass-v1.3-trusted-knowledge-maintenance-source-audit.md)
16. [1.3 可信认知维护实施方案](../superpowers/plans/2026-07-31-compass-v1.3-trusted-knowledge-maintenance.md)
17. [1.4 行为场景与动态视图来源审计](../research/compass-v1.4-behavior-views-source-audit.md)
18. [1.4 与现有能力差距复核](../research/compass-v1.4-behavior-views-gap-review.md)
19. [1.4 现有实现逻辑适配图](../research/compass-v1.4-existing-logic-map.md)
20. [1.4 有证据的行为场景实施方案](../superpowers/plans/2026-07-31-compass-v1.4-evidence-backed-behavior-scenarios.md)
21. [1.5 分级可信自动沉淀实施方案](../superpowers/plans/2026-08-03-compass-v1.5-tiered-auto-settlement.md)

## 模块文档

- [项目身份](modules/project-identity.md)
- [本地存储](modules/local-store.md)
- [经验记忆](modules/experience-memory.md)
- [当前事实基线](modules/baseline.md)
- [有界召回](modules/recall.md)
- [分级可信自动沉淀](modules/auto-learning.md)
- [渐进式可视化文档](modules/progressive-documents.md)
- [插件适配层](modules/adapters.md)

## 文档与开发规则

- 本目录描述产品方向和模块契约，不代替模块实施计划。
- 每个阶段开发前单独形成设计和计划。
- 后续模块不得绕过尚未稳定的基础模块。
- 1.0 作为兼容性基线保持封板；1.1 增量加入候选学习；1.2 增量加入稳定模块身份、覆盖观察和渐进式可视化文档；1.3 增量加入可信认知维护与正式 revision 历史；1.4 增加有证据的行为场景和动态时序视图；1.5 将可靠新认知自动沉淀，把候选收缩为例外审核队列。
- 未经阶段验收，不提前宣传后续能力已经可用。
