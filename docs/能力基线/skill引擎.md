# Skill 引擎 能力基线

<!-- baseline-id: skill-engine -->
<!-- baseline-paths: plugins/compass-workflow/skills/compass-workflow/SKILL.md -->
<!-- verified-at: 2026-07-31 -->
<!-- code-anchor: none -->

## 模块定位

`SKILL.md` 定义罗盘的自然语言行为边界：Codex 负责当前开发任务，罗盘在明确激活时召回、保存和展示项目认知。

## 行为契约

- 用户明确说“罗盘”，或当前任务已经激活罗盘时才启用；不因普通开发任务自动加载。
- “记住”保存用户明确确认的稳定经验；“查看”查询事实、关系、经验和派生文档；关系图仅在用户明确要求时生成。
- 激活期间可提议普通认知候选，但 AI 不能自动确认、拒绝或提升候选。
- 对正式 `needs-review` 事实和关系，可查询有界复核队列，并提议刷新证据、修订内容或退役记录；用户明确确认后才调用维护确认工具。
- 对 active 记录的 revise / retire 先读取记录历史，使用当前 revision 和指纹防止旧提议覆盖新记录；跨任务先查询项目级维护候选。
- 所有工具都传目标项目绝对 `cwd`；MCP 不可用时 CLI 使用等价 JSON 输入输出；不读取目标项目的 `AGENTS.md` 或 `CLAUDE.md`。

## 边界

- 不注册 Stop hook、后台 watcher 或完整对话保存；
- 不自动维护、删除或覆盖正式认知；
- 不把普通 1.1 候选混入 1.3 维护队列；
- 不生成一次性全仓 Wiki，也不把派生文档当作权威事实。
