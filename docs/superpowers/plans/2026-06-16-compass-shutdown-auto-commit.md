# Compass Shutdown Auto Commit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make "罗盘收工" guide agents to automatically create a commit when the current work has a clear, verified commit boundary.

**Architecture:** This is a guidance-surface change, not a new deterministic hook. The behavior is encoded in the Compass skill, README, init-generated project guidance, and smoke checks that enforce those strings across future upgrades.

**Tech Stack:** Node.js smoke checks in `scripts/check.mjs`, Markdown guidance in `README.md` and `SKILL.md`, template strings in `init-compass.mjs`.

---

## File Structure

- Modify `scripts/check.mjs`: add failing smoke-check expectations for automatic commit guidance and generated `commit 状态` reporting.
- Modify `plugins/compass-workflow/skills/compass-workflow/SKILL.md`: update semantic entry, sync section, scripts section, and finish report guidance.
- Modify `README.md`: update public docs for "罗盘收工", default principles, and daily usage.
- Modify `plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs`: update `workflowDoc`, `agentWorkflowSection`, and initialized AGENTS guidance.
- Modify this plan file as steps are completed.

### Task 1: Add Failing Smoke Checks

**Files:**
- Modify: `scripts/check.mjs`

- [x] **Step 1: Edit smoke checks to require commit guidance**

In `scripts/check.mjs`, update the existing documentation checks so they require these phrases in README, SKILL, and init guidance:

```js
for (const phrase of ["罗盘收工", "自动 commit", "commit 状态", "已提交", "无需提交", "需要确认"]) {
  if (!content.includes(phrase)) throw new Error(`${name} missing shutdown auto commit guidance: ${phrase}`);
}
```

Add this as a new check near the existing Compass workflow documentation checks:

```js
runCheck("Compass workflow documents shutdown auto commit", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const init = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs"), "utf8");
  for (const [name, content] of [
    ["README.md", readme],
    ["SKILL.md", skill],
    ["init-compass.mjs", init],
  ]) {
    for (const phrase of ["罗盘收工", "自动 commit", "commit 状态", "已提交", "无需提交", "需要确认"]) {
      if (!content.includes(phrase)) throw new Error(`${name} missing shutdown auto commit guidance: ${phrase}`);
    }
  }
  pass("Compass workflow documents shutdown auto commit");
});
```

- [x] **Step 2: Strengthen generated AGENTS checks**

In the `compass upgrade refreshes project guidance` and `init-compass smoke test creates no project hook` checks, add `commit 状态` to the existing phrase arrays that inspect generated `AGENTS.md`.

- [x] **Step 3: Run tests to verify RED**

Run:

```bash
npm run check
```

Expected: FAIL with `missing shutdown auto commit guidance` or missing generated `commit 状态`. This proves the smoke checks catch the current missing behavior.

### Task 2: Update Guidance Surfaces

**Files:**
- Modify: `plugins/compass-workflow/skills/compass-workflow/SKILL.md`
- Modify: `README.md`
- Modify: `plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs`

- [x] **Step 1: Update SKILL.md**

Change "罗盘收工" from sync-only wording to:

```markdown
说“罗盘收工”时先看 diff，改变基线断言才同步，小改可跳过；同步判断和最小相关验证完成后，若改动属于本轮单一主题且提交边界清楚，自动 commit；若存在多主题、非本轮改动、验证失败或同步未完成，先汇报并等待确认。
```

Also update the sync/finish guidance so the final report includes:

```markdown
- `commit 状态：已提交 / 无需提交 / 需要确认`
```

- [x] **Step 2: Update README.md**

Update the semantic entry table row for "罗盘收工" to mention automatic commit, and add a short paragraph under default principles:

```markdown
罗盘收工会在同步判断和最小相关验证后自动 commit：只有当前改动是本轮单一主题且提交边界清楚时才提交；多主题、非本轮改动、验证失败或同步未完成时，先列出文件和原因，等待用户确认。
```

Update the completion report wording wherever it currently only mentions `sync 状态 / 理由 / 后续动作`.

- [x] **Step 3: Update init-compass.mjs templates**

Update `workflowDoc`, `agentWorkflowSection`, and `agentsSection` so initialized/upgraded projects inherit the same behavior. The generated workflow block must include:

```markdown
- `commit 状态：已提交 / 无需提交 / 需要确认`
```

### Task 3: Verify GREEN And Commit

**Files:**
- Modify: `docs/superpowers/plans/2026-06-16-compass-shutdown-auto-commit.md`

- [x] **Step 1: Run full smoke check**

Run:

```bash
npm run check
```

Expected: PASS, with all checks passing.

- [x] **Step 2: Inspect diff and status**

Run:

```bash
git diff -- README.md plugins/compass-workflow/skills/compass-workflow/SKILL.md plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs scripts/check.mjs docs/superpowers/plans/2026-06-16-compass-shutdown-auto-commit.md
git status --short
```

Expected: only the planned files changed.

- [x] **Step 3: Commit implementation**

Run:

```bash
git add README.md plugins/compass-workflow/skills/compass-workflow/SKILL.md plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs scripts/check.mjs docs/superpowers/plans/2026-06-16-compass-shutdown-auto-commit.md
git diff --cached --name-only
git commit -m "feat: 罗盘收工自动提交"
```

Expected: commit succeeds after the staged diff contains only this feature.
