# Compass Migration Guide

Use this when adding Compass Workflow to a repository that does not already have it.

## Minimal Repository Layout

Default v2 layout:

```text
docs/compass/
  index.md
  workflow.md
  baselines/
    _template.md
  cuts/
    _template.md
    archive/
  surveys/
  audits/
scripts/compass/
  compass-index.mjs
  baseline-freshness.mjs
  baseline-drift-check.mjs
```

Legacy layout, for existing Chinese-path projects:

```text
docs/能力基线/
  _模板.md
docs/superpowers/plans/
  _模板.md
  archive/
.claude/scripts/
  baseline-freshness.mjs
  baseline-drift-check.mjs
```

Optional Claude-specific command files can be added under `.claude/commands/`, but Codex can operate from `AGENTS.md` and this skill without them.

## AGENTS.md Snippet

Add a concise project-local rule:

```md
## Compass Workflow

For existing non-trivial modules, keep a current-truth baseline in `docs/compass/baselines/<module>.md`.

- Before changing an existing module, read its baseline. If missing and the module is complex, create one first.
- For multi-file, route, contract, or data model changes, write a scoped cut plan in `docs/compass/cuts/` and get confirmation before implementation.
- After implementation, sync the baseline so it reflects the new reality.
- Baselines record current truth only. Plans record intent.
```

## Bootstrap Steps

From the repository root, run:

```bash
node /path/to/compass-workflow/scripts/init-compass.mjs
```

The initializer:

1. Creates directories and templates if missing.
2. Copies `compass-index.mjs`, `baseline-freshness.mjs`, and `baseline-drift-check.mjs` into `scripts/compass/`.
3. Creates or updates a marked Compass section in `AGENTS.md`.
4. Leaves existing `CLAUDE.md` unchanged by default.
5. Creates a human-facing dashboard at `docs/compass/index.md`.
6. Asks the human/agent to choose `/survey` or the first `/baseline` target next.

The initializer also writes script trigger rules into `AGENTS.md`, so future agents know when to refresh the index or run drift checks.

Options:

- `--force`: overwrite existing Compass templates/scripts. Use only with explicit user approval.
- `--claude-link`: if `CLAUDE.md` is missing, create a minimal file containing `@AGENTS.md`.
- `--legacy-layout`: initialize the older `docs/能力基线/` + `docs/superpowers/plans/` + `.claude/scripts/` structure.

Do not generate baselines for every module by default. Baselines are trigger-based: create them when a module is about to be changed or when the user wants control over that area.
