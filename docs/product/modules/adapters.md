# 插件适配层

## 目标

让 Codex 和其他支持的平台通过统一核心使用罗盘，不在不同入口重复业务规则。

## 组成

- Codex Skill；
- 本地 MCP；
- CLI fallback；
- Claude Code fallback；
- manifest 和分发配置。

## 职责

- 将“罗盘、记住、查看”映射为核心操作；
- 选择 MCP 或 CLI；
- 传递一致 payload；
- 将结构化结果转换为用户表达；
- 在罗盘失败时保持普通开发可继续。

## 核心规则

- MCP、CLI 和 Skill 使用同一核心服务。
- 适配层不直接读写持久化文件。
- 适配层不实现项目身份、生命周期和召回评分。
- bundled MCP 不要求用户安装 npm 依赖。
- Claude 不支持 bundled MCP 时只提供 Skill 和 CLI fallback。

## 非目标

- 不创建第二套业务逻辑；
- 不接管 Codex 的计划和执行；
- 不注册自动生命周期 hook；
- 不实现通用 Agent。

## 契约级验收

- MCP 与 CLI 对相同输入返回一致数据和错误码；
- MCP bundle 在无 `node_modules` 的插件目录中可运行；
- 普通开发任务不触发 Skill；
- MCP 不可用时 CLI 可以完成同一核心操作；
- 适配器失败不阻塞普通任务。
