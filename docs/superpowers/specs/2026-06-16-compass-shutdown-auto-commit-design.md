# Compass Shutdown Auto Commit Design

## Context

Compass currently treats "罗盘收工" as an end-of-work check for baseline sync:
inspect the diff, decide whether baseline assertions changed, sync when needed,
and report the sync status. This leaves a practical gap: after the work is
complete, verified, and safe to close, the user still has to ask for a commit.

The desired behavior is that "罗盘收工" should commit automatically when the
current change set is safe to commit.

## Goals

- Extend "罗盘收工" to include commit handling after sync judgment.
- Keep the behavior automatic for clear single-topic work.
- Preserve the existing safety rule that a dirty worktree is not the same as a
  clean commit boundary.
- Avoid silently committing unrelated or multi-topic user changes.
- Ensure initialized and upgraded projects inherit the new guidance.

## Non-Goals

- Do not add a deterministic auto-commit hook. Commit creation remains an agent
  action guided by Compass rules, because only the agent has enough context to
  judge task scope and unrelated user edits.
- Do not require sync for every small edit.
- Do not change release automation.

## Recommended Approach

Update the Compass guidance surfaces rather than adding a new script:

- `plugins/compass-workflow/skills/compass-workflow/SKILL.md`
- `README.md`
- `plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs`
- `scripts/check.mjs`

This matches the current implementation style: semantic entries such as
"罗盘开工" and "罗盘收工" are enforced by skill and project guidance, while
deterministic scripts provide supporting checks.

## Behavior

When the user says "罗盘收工":

1. Inspect `git status` and the relevant diff.
2. Decide whether any changed baseline assertions require sync.
3. If sync is required, update baselines, archive the cut when applicable, and
   refresh the Compass index.
4. Run the smallest relevant verification available from project rules.
5. If the remaining changed files are a clear single-topic change set, stage
   only those files and create a commit automatically.
6. If the change set is empty, report that no commit is needed.
7. If the change set is ambiguous, multi-topic, includes non-current-task files,
   or verification failed, do not commit. Report the file list and the decision
   needed from the user.

Commit messages should follow project rules. In this repository and Chinese
Compass projects, use the existing style:

```text
type: 简短中文描述
```

## Reporting

The completion report should include both sync and commit state:

- `sync 状态：已完成 / 不需要 / 需要后续处理`
- `commit 状态：已提交 / 无需提交 / 需要确认`
- `理由：...`
- `后续动作：无 / ...`

When a commit is created, include the short commit hash.

## Safety Rules

- If there are multiple unrelated themes, stop before commit and ask whether to
  split or combine them.
- If files appear unrelated to the current task, stop before commit.
- If verification fails or was skipped for a reason that makes the change risky,
  stop before commit.
- If sync is required but cannot be completed, stop before commit.
- Never stage broad paths such as `.` unless the inspected changed file set is
  already known to belong to the current task.

## Testing

Update `scripts/check.mjs` so the smoke checks require:

- The skill, README, and init-generated project guidance all mention automatic
  commit handling during "罗盘收工".
- The generated `AGENTS.md` workflow block includes `commit 状态`.
- The guidance keeps the existing multi-topic commit-boundary protection.
