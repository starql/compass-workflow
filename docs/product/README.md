# 罗盘产品文档

- 文档状态：待评审
- 目标版本：分阶段演进至 1.0
- 更新日期：2026-07-28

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

## 模块文档

- [项目身份](modules/project-identity.md)
- [本地存储](modules/local-store.md)
- [经验记忆](modules/experience-memory.md)
- [当前事实基线](modules/baseline.md)
- [有界召回](modules/recall.md)
- [自动候选学习](modules/auto-learning.md)
- [插件适配层](modules/adapters.md)

## 文档与开发规则

- 本目录描述产品方向和模块契约，不代替模块实施计划。
- 每个阶段开发前单独形成设计和计划。
- 后续模块不得绕过尚未稳定的基础模块。
- 当前 `codex/compass-v1-mvp` 只作为技术原型，不代表 1.0 已完成。
- 未经阶段验收，不提前宣传后续能力已经可用。
