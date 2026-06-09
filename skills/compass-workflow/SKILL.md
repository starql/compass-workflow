---
name: compass-workflow
description: Use when the user mentions 罗盘, compass workflow, 能力基线, baseline, cut, sync, survey, or audit for AI coding work; use to initialize or operate a long-running project workflow that separates current truth from plans, chooses small implementation cuts, audits drift, and syncs module truth back into repository documents.
metadata:
  short-description: Maintain module truth and scoped cuts for long AI coding projects
---

# Compass Workflow

## Purpose

Compass Workflow keeps long-running AI coding projects oriented by separating:

- **Current truth**: module baselines in the repository.
- **Intent**: specs and implementation plans.
- **Execution**: one small cut at a time.
- **Drift control**: audit and sync after reality changes.

Use the repository as the source of truth. The skill teaches the workflow; the project stores the actual baselines, plans, hooks, and scripts.

## First Step

When this skill triggers, inspect the target repository for local Compass files:

- `AGENTS.md`
- `docs/compass/`
- `docs/compass/index.md`
- `docs/compass/baselines/`
- `docs/compass/cuts/`
- `docs/能力基线/`
- `docs/engineering/能力基线工作流.md`
- `.claude/commands/{survey,baseline,cut,sync,audit}.md`
- `scripts/compass/baseline-freshness.mjs` or `.claude/scripts/baseline-freshness.mjs`
- `scripts/compass/baseline-drift-check.mjs` or `.claude/scripts/baseline-drift-check.mjs`

If local instructions exist, follow them over this skill. If they conflict, tell the user the conflict and prefer the repository's `AGENTS.md`.

## Command Mapping

- `/survey [scope]`: broad, shallow project map for unfamiliar or out-of-control projects. Output a module map and recommend the first baseline target. Do not deep-dive or create baselines.
- `/baseline <module>`: establish or update the module's current-truth document by reading code, config, data where needed, and historical plans only as intent.
- `/cut <module> [topic]`: read the baseline only, list candidate cuts from gaps/debt, then write a scoped plan with explicit do/not-do boundaries and acceptance checks. Do not edit the baseline.
- Implement the approved plan: make the code change. Follow project rules for tests, lint, commits, and approvals.
- `/sync <module>`: after implementation, update the baseline to reflect new reality, archive the plan, and commit according to project rules.
- `/audit <module>`: read-only verification of baseline assertions against current code. Report consistency, uncertainty, and drift with evidence.

## Operating Rules

1. Before changing an existing module, read its baseline. If none exists and the module is non-trivial, create one with `/baseline`.
2. For multi-file work, contract changes, routing changes, or data model changes, create a `/cut` plan and get user confirmation before implementation.
3. After implementation, run `/sync` so the baseline reflects the new reality.
4. Keep baselines truthful: current behavior only, not desired behavior.
5. Keep `/cut` read-only with respect to baselines. Plans may cite baseline sections but should not duplicate them.
6. Prefer small, cohesive cuts with acceptance criteria over large ambiguous refactors.
7. Use scripts for drift calculations instead of estimating freshness from memory.

## Script Triggers

Use the repository-local script path from the active layout:

- v2: `scripts/compass/`
- legacy: `.claude/scripts/`

Run scripts at these times:

- After `init-compass`: run `compass-index.mjs --write`.
- After creating or updating a baseline: run `compass-index.mjs --write`.
- After creating, updating, archiving, or syncing a cut: run `compass-index.mjs --write`.
- During `/audit <module>`: run `baseline-freshness.mjs <module>` before writing the audit report.
- When the user asks about overall Compass health, drift, stale baselines, or "what should I trust": run `baseline-drift-check.mjs`.
- Do not run Compass scripts for tiny unrelated edits that do not touch Compass-managed modules or docs.

If scripts are missing, say so, then offer to run `init-compass` or copy the missing script from this skill.

## Coordination With Superpowers And Optional OpenSpec

Default workflow is Compass + Superpowers. OpenSpec is not part of the default flow unless the project has explicitly adopted it.

- Compass baseline/audit/sync: current truth and drift control.
- Superpowers: brainstorming, design specs, detailed implementation plans, and execution workflows when available.
- Compass cut: a scoped implementation slice that may cite a Superpowers spec/plan; do not duplicate their content into the baseline.
- OpenSpec: optional future formal change-spec layer for API contracts, data models, cross-module behavior, or long-lived product/interface requirements.

Use this decision rule:

- Tiny edit: do it directly.
- Existing complex module with unclear reality: baseline first, then cut.
- Fuzzy new feature: Superpowers brainstorming/spec first, then align with baseline and cut.
- Contract/model/API/cross-module behavior change: baseline current reality, then use Superpowers spec or project docs for the target change; use OpenSpec only if the project has adopted it or the user explicitly asks.
- After any implementation changes reality: sync baseline regardless of whether Superpowers was used.

If Superpowers is not installed in the current environment, do not pretend it is available. Use Compass plus repository docs, and tell the user the optional planning layer is missing. If OpenSpec is not installed, do not mention it unless the task explicitly needs formal spec governance.

## Bootstrap

If the repository lacks Compass files and the user asks to initialize or adopt the workflow:

1. Read `references/migration-guide.md` if the user wants details or the repository has unusual agent files.
2. From the repository root, run `node <skill-dir>/scripts/init-compass.mjs`.
   - Use `--force` only if the user explicitly wants to overwrite existing Compass templates/scripts.
   - Use `--claude-link` only if the user wants a missing `CLAUDE.md` created with `@AGENTS.md`.
   - Use `--legacy-layout` only when the project already wants the older `docs/能力基线/` + `docs/superpowers/plans/` layout.
3. Review the script output and tell the user which files were created or updated.
4. Tell the user that `docs/compass/index.md` (or legacy `docs/能力基线/_index.md`) is the human-facing dashboard.
5. Do not create module baselines until the user names a target module or asks for `/survey`.

## References

- For a plain-language overview: `references/introduction.md`
- For the full workflow: `references/workflow.md`
- For templates: `references/templates.md`
- For installing into a new repository: `references/migration-guide.md`
