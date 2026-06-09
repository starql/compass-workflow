# Compass Workflow Reference

## Core Model

Most AI coding workflows record intent: plans, specs, and task lists. Compass adds a durable current-truth layer so a future agent can know what a module actually does now.

Artifacts:

- **Index**: `docs/compass/index.md`, the human-facing dashboard and entry point.
- **Baseline**: `docs/compass/baselines/<module>.md`, the current truth of a module.
- **Cut plan**: `docs/compass/cuts/<date>-<module>-<topic>.md`, the intent for one cut.
- **Archived cut**: completed plans moved to `docs/compass/cuts/archive/`.
- **Survey map**: `docs/compass/surveys/<date>-survey.md`, the broad project map.
- **Audit report**: `docs/compass/audits/` when the user wants to save one; otherwise report in chat.

Existing projects may use the legacy layout `docs/能力基线/` and `docs/superpowers/plans/`. Follow the project-local `AGENTS.md` if it already defines a layout.

## Freshness And Staleness

Not every Compass file is supposed to stay current:

- `baselines/`: live truth. Staleness is a problem; sync or audit it.
- `cuts/`: active intent. It should either progress or be archived/cancelled.
- `cuts/archive/`: historical intent. It may be stale by design.
- `surveys/`: dated map snapshots. They may be stale by design.
- `audits/`: dated verification snapshots. They may be stale by design.

Regenerate the dashboard with:

```bash
node scripts/compass/compass-index.mjs --write
```

## Lifecycle

1. **Survey**: broad and shallow map for unfamiliar projects. Identify modules, entry points, risk signals, tests, churn, and the first baseline target.
2. **Baseline**: read code and actual configuration/data where necessary. Write current truth, not desired design.
3. **Cut**: use baseline gaps and technical debt as the menu. Pick one small cut and write a plan with do/not-do scope.
4. **Implement**: change code according to the accepted plan.
5. **Sync**: update the baseline after reality changes and archive the plan.
6. **Audit**: periodically or before trusting a baseline, verify claims against code and calculate drift from anchors.

## Baseline Sections

Use these core sections:

1. Module positioning
2. External capabilities
3. Behavior contracts
4. Current real state and gaps
5. Data model
6. Historical decisions
7. Technical debt and fragility

The exact section count can follow the local project template. The important invariant is that behavior, reality gaps, data model, decisions, and debt are explicit.

## Metadata

Each baseline should include machine-readable metadata near the top:

```md
<!-- baseline-id: listing-generation -->
<!-- baseline-paths: backend/src/services/listing-generation, frontend/src/views/listings -->
<!-- verified-at: 2026-06-09 -->
<!-- code-anchor: abc1234 -->
```

- `baseline-id`: stable id for cross-file references.
- `baseline-paths`: source path prefixes owned by the baseline.
- `verified-at`: date when the baseline was last checked.
- `code-anchor`: code commit hash the baseline describes. Use `none` only for pure documentation correction with a clear note.

## Commit Rules

Prefer two commits:

1. Code commit: source and generated code only, no baseline truth files.
2. Sync commit: baseline updates, plan archive, and related docs only.

The baseline's `code-anchor` points to the code commit, not the sync commit.

## Audit Output

For each baseline assertion, report:

- `✅ consistent`: code supports the baseline claim.
- `⚠️ uncertain`: code/config/data cannot confirm the claim without product judgment or runtime evidence.
- `❌ drifted`: code contradicts the baseline; include file and line evidence.

Do not fix during audit unless the user explicitly switches from audit to sync/baseline update.
