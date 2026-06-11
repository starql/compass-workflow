# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 仓库定位

这是 Compass Workflow（罗盘工作流）的 Claude Code / Codex 双端插件仓库。它为 AI 编码长项目提供一套「当前真相与计划意图分离」的工作流系统：通过能力基线（baseline）记录模块真实状态、切口 plan（cut）控制变更范围、审计与同步（审计/同步）防止文档漂移。

## 目录结构

```
plugins/compass-workflow/         # 插件源码与分发包（唯一编辑目标）
  .claude-plugin/plugin.json      # Claude Code plugin 清单
  .codex-plugin/plugin.json       # Codex plugin 清单
  hooks/hooks.json                # Claude Code / Codex 插件级 Stop hook
  skills/compass-workflow/        # 插件内 skill
    SKILL.md                      # Skill 定义与触发规则
    agents/openai.yaml            # Codex agent 配置
    references/                   # 长文参考文档（SKILL.md 引用的详细说明）
    scripts/                      # 确定性脚本（不依赖 LLM 的操作）

.claude-plugin/marketplace.json   # Claude Code marketplace 注册
.agents/plugins/marketplace.json  # Codex marketplace 注册
```

**核心约束**：`plugins/compass-workflow/` 是唯一源码与分发目标，不再维护外层 `skills/` 副本。

## 脚本设计原则

所有脚本都是纯 Node.js（无外部依赖），通过 shell out 调用 git 获取仓库信息。脚本遵循「失败开放」原则：任何异常情况 exit 0，绝不因 hook 或脚本自身问题卡住用户。

- `init-compass.mjs`：幂等初始化，支持 `--legacy-layout`（旧中文路径布局）、`--force`（覆盖已有模板）、`--claude-link`（创建 CLAUDE.md 引用 AGENTS.md）
- `compass-index.mjs`：自动检测 v2/legacy 布局，从基线元数据生成仪表盘表格
- `baseline-freshness.mjs` / `baseline-drift-check.mjs`：读取 baseline 顶部的 `baseline-paths` 和 `code-anchor` 元数据，通过 git log 确定性计算漂移
- `baseline-guard.mjs`：读取 stdin 的 hook JSON，对比 git status 与 baseline-paths，智能静默进行中 cut 声明的模块；Stop hook 轻提醒并降频，`--strict` 用于提交/发版前强检查
- `compass-baseline-lint.mjs`：检查基线是否足够具体、可审计，不判断业务内容真假
- `check.mjs`：零依赖检查 JSON、插件结构、初始化和 hook smoke tests
- `release.mjs`：发版脚本，从 `package.json` 读取当前版本，要求工作区干净，升版后运行 `npm run check`，再只提交发布相关文件、打 tag 并 push

## 版本管理

`package.json` 的 `version` 是版本号的唯一来源。发版使用 `pnpm release`（等价 `--patch`）：

```bash
pnpm release             # --patch，0.2.0 → 0.2.1
pnpm release:minor       # --minor，0.2.0 → 0.3.0
pnpm release:major       # --major，0.2.0 → 1.0.0
```

`release.mjs` 会自动把版本写入 5 个 JSON 文件 + 插件内 `init-compass.mjs` 的 `VERSION` 常量，然后 commit + tag + push。

## 关键约定

- 仓库使用中文 Commit message，格式 `type: 简短描述`
- 代码变量/函数名使用英文
- 没有构建步骤；使用零依赖 smoke checks（`npm run check`）验证插件结构、初始化、迁移和 hook 行为
- 兼容两种项目布局：v2（`docs/compass/`）和 legacy（`docs/能力基线/` + `docs/superpowers/plans/`）
