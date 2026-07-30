# AGENTS.md

## 项目规则

- 本仓库是 Compass Workflow 的插件源码与分发仓库，主要修改范围是 `plugins/compass-workflow/`、`scripts/`、README 和相关清单文件。
- 保持脚本零外部依赖和失败开放；不要让插件检查阻塞用户的正常开发流程。
- 罗盘只在用户明确要求时启用，不注册自动 Stop hook，不读取或修改目标项目的 `AGENTS.md`、`CLAUDE.md`。
- 修改插件行为、Core、Skill、MCP、CLI 或分发清单后运行 `pnpm check`。
- 发版通过 `pnpm release` 系列命令执行，运行前必须确保工作区干净。
