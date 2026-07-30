# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 仓库定位

这是 Compass Workflow（罗盘）的 Claude Code / Codex 双端插件仓库。罗盘是一个显式激活、随真实开发持续生长的项目认知与可视化系统。

它维护项目事实、关系和经验，绑定源码证据，在证据变化时标记待复查，并生成可重建的项目或模块地图。它不管理目标、切片、开工、收工、同步或漂移审计。

## 目录结构

```text
plugins/compass-workflow/
  core/                            # 项目身份、存储、事实、关系、经验、召回与视图
  mcp/src/server.mjs               # MCP 薄适配层源码
  mcp/dist/server.mjs              # 自包含分发产物
  scripts/                         # CLI、doctor 和导出
  skills/compass-workflow/
    SKILL.md                       # 唯一编排 Skill
    agents/openai.yaml             # Codex agent 配置
  .mcp.json                        # 插件 MCP 配置
  .claude-plugin/plugin.json       # Claude Code 清单
  .codex-plugin/plugin.json        # Codex 清单

tests/compass-v1/                  # 1.0 契约与闭环测试
scripts/build-mcp.mjs              # MCP 单文件构建
scripts/check.mjs                  # 分发契约检查
scripts/release.mjs                # 发版脚本
```

`plugins/compass-workflow/` 是唯一插件源码与分发目标。旧版 Skill scripts、references、项目内初始化和迁移运行时已删除。

## 实现约束

- 罗盘只在用户明确要求后启用。
- 不注册自动 Stop hook。
- 不读取或修改目标项目的 `AGENTS.md`、`CLAUDE.md`。
- 不向目标项目写入罗盘文件；权威数据保存在 `~/.compass/`。
- Core、CLI 和分发后的 MCP 保持零运行时依赖。
- MCP 和 CLI 只适配 `CompassService`，不重复实现业务规则。
- 存储与可视化失败必须失败开放，不阻塞普通开发。

## 验证

修改插件行为、Core、Skill、MCP、CLI 或清单后运行：

```bash
pnpm check
```

该命令构建 bundled MCP，运行 `tests/compass-v1/`，再检查分发文件和清单契约。

## 版本管理

`package.json` 的 `version` 是版本号唯一来源。`scripts/release.mjs` 会同步：

- 两个插件清单；
- 两个 marketplace 清单；
- `core/constants.mjs` 的 `PRODUCT_VERSION`；
- bundled MCP 构建产物。

发版前必须保持工作区干净。未经用户明确要求，不自动提交或发版。
