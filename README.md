# Compass Workflow

Compass Workflow（罗盘工作流）是给 AI coding 长项目使用的项目导航系统。

它把项目里的信息分成三层：

- **Current truth**：模块当前真实状态，写在 baseline 里。
- **Intent**：规格、设计、实施计划，记录想做什么。
- **Execution**：一次只切一刀，做完再 sync 回写真相。

罗盘不是让项目多写文档，而是让 AI 在长项目里不靠记忆和猜测工作：改已有复杂模块前先看当前地图，改完再更新地图。

## What It Gives You

- `baseline`：记录模块现在真实是什么。
- `cut`：从当前真相里切出一个小而清楚的实施计划。
- `sync`：代码变更后，把新的现实回写到 baseline。
- `audit`：只读检查 baseline 和代码是否漂移。
- `survey`：陌生或失控项目里，先粗看全局，决定第一刀打哪里。
- `init-compass.mjs`：把罗盘目录、模板、脚本和 `AGENTS.md` 项目规则安装到目标仓库。

## Agent Install

Compass should usually be installed globally in each agent harness you use. Project adoption still happens later with `init-compass`.

### Codex Plugin / Marketplace

Recommended for Codex:

```bash
codex plugin marketplace add starql/compass-workflow --ref main
codex plugin add compass-workflow@compass-workflow
```

Then restart Codex or start a new thread so the plugin skills are loaded.

For this private repository, the machine must already have access:

```bash
gh auth login -h github.com
gh auth setup-git
```

or:

```bash
export GH_TOKEN=...
```

Update later:

```bash
codex plugin marketplace upgrade compass-workflow
codex plugin add compass-workflow@compass-workflow
```

### Claude Code Plugin / Marketplace

Recommended for Claude Code:

```bash
claude plugin marketplace add starql/compass-workflow
claude plugin install compass-workflow@compass-workflow --scope user
```

Then restart Claude Code or start a new session so the plugin skills are loaded.

Update later:

```bash
claude plugin marketplace update compass-workflow
claude plugin update compass-workflow
```

### Codex Skill Direct Install

Use Codex's built-in skill installer:

```bash
python3 ~/.codex/skills/.system/skill-installer/scripts/install-skill-from-github.py \
  --repo starql/compass-workflow \
  --path skills/compass-workflow
```

Then restart Codex so the new skill is loaded.

Use this path when plugin marketplace install is unavailable or you only want the single Skill copied into `~/.codex/skills`.

## Manual Install

If you prefer to install from a local clone:

```bash
git clone git@github.com:starql/compass-workflow.git
mkdir -p ~/.codex/skills
rsync -a compass-workflow/skills/compass-workflow/ ~/.codex/skills/compass-workflow/
```

Restart Codex after copying the skill.

## Initialize A Project

After installing the skill, open a target project and tell Codex:

```text
使用罗盘初始化这个项目
```

Or run the initializer directly from the target project root:

```bash
node ~/.codex/skills/compass-workflow/scripts/init-compass.mjs
```

You can also initialize a project from any directory:

```bash
node ~/.codex/skills/compass-workflow/scripts/init-compass.mjs --root /path/to/project
```

The initializer creates:

```text
docs/compass/
  index.md
  workflow.md
  baselines/_template.md
  cuts/_template.md
  cuts/archive/
  surveys/
  audits/

scripts/compass/
  compass-index.mjs
  baseline-freshness.mjs
  baseline-drift-check.mjs
```

It also creates or updates `AGENTS.md` with project-level Compass rules, so future agents know the repository has adopted Compass.

## Daily Usage

Typical flow for an existing complex module:

```text
read baseline -> cut -> implement -> sync
```

For unfamiliar or messy projects:

```text
survey -> choose module -> baseline -> cut
```

For tiny bugs, small style changes, or one-off scripts, do not use Compass unless the project rules say otherwise.

## With Superpowers

Compass and Superpowers are complementary:

- Compass answers: "What is true in this project right now?"
- Superpowers helps with: brainstorming, design specs, implementation plans, execution discipline.

Recommended default:

```text
Compass baseline/audit/sync + Superpowers brainstorming/plans when the task is fuzzy or large
```

OpenSpec is not required by default. Add it only if a project needs formal spec governance for contracts, APIs, data models, or cross-team change proposals.

## Repository Layout

```text
.agents/plugins/marketplace.json
plugins/
  compass-workflow/
    .codex-plugin/plugin.json
    skills/compass-workflow/

skills/
  compass-workflow/
    SKILL.md
    agents/openai.yaml
    references/
    scripts/
```

The skill body stays small. Longer explanations live in `references/` and deterministic operations live in `scripts/`.
