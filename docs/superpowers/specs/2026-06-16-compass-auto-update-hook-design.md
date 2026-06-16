# Compass Auto Update Hook Design

## Context

Compass currently ships a plugin-level Stop hook that runs `baseline-guard.mjs`.
The hook is intentionally low-noise and failure-open: it reminds about possible
baseline drift, but it does not mutate project files. Project upgrades already
exist through `compass-upgrade.mjs`, which can update installed plugins, refresh
`AGENTS.md`, refresh Compass templates, and run `compass-doctor.mjs`.

The new behavior should keep that boundary: automatic checks may update the
installed Compass plugin, but they must not silently rewrite the active project.

## Decision

Implement a separate update checker script and call it from the plugin Stop hook.
The checker follows a half-automatic policy:

1. Detect whether a Compass plugin update may be available.
2. If an update is available, run the installed plugin manager update commands
   for available CLIs.
3. Do not run `compass-upgrade.mjs` automatically.
4. After a successful plugin update, print a concise reminder that project
   guidance may need a manual refresh through `compass-upgrade.mjs --root PROJECT_ROOT`
   or the natural-language "罗盘接入/升级" flow.

## Components

- `compass-update-check.mjs`
  - New zero-dependency Node.js script under the bundled Compass scripts
    directory.
  - Reads hook JSON from stdin and uses `input.cwd || process.cwd()` as the
    target project for user-facing guidance.
  - Uses a temp-directory cache to avoid repeated checks.
  - Supports manual flags for checks and smoke tests:
    - `--force`: ignore the cache and check now.
    - `--dry-run`: report intended commands without executing them.
    - `--cache-ttl-hours HOURS`: override cache TTL for tests or local tuning.

- `hooks/hooks.json`
  - Add a second Stop command after `baseline-guard.mjs`.
  - The update checker should have a short timeout and a status message that
    makes clear it checks Compass updates, not project drift.

- Documentation
  - README and skill docs should describe the half-automatic boundary.
  - Generated project guidance should say automatic plugin updates may happen,
    while project rule refresh still requires explicit upgrade/init action.

## Update Detection

Use the plugin managers as the source of truth instead of scraping remote
versions manually. The script should:

1. Detect available CLIs with `command -v codex` and `command -v claude`.
2. For Codex, run:
   - `codex plugin marketplace upgrade gylc`
   - `codex plugin add compass-workflow@gylc`
3. For Claude Code, run:
   - `claude plugin marketplace update gylc`
   - `claude plugin update compass-workflow@gylc`
4. Treat non-zero command exits as skipped or failed, not fatal.

Because plugin manager output may vary by version, the first implementation does
not need to parse exact old/new semantic versions. It can report whether update
commands ran successfully and remind users to refresh project guidance only when
at least one update command succeeds.

## Noise And Safety

- Default cache TTL: 24 hours.
- Cache key: global Compass update checker identity plus available CLI set.
- Failure-open: all unexpected errors exit 0.
- No project file writes.
- No baseline or cut writes.
- No automatic `compass-upgrade.mjs`.
- If no plugin CLI exists, stay silent in hook mode.

## User Message

When an update command succeeds, print a short message like:

```text
罗盘更新提醒：已尝试更新 Compass 插件。当前项目规则不会自动改写；如需刷新 AGENTS.md 和模板，请运行 compass-upgrade.mjs --root PROJECT_ROOT，或说“罗盘升级这个项目”。
```

## Tests

Add smoke checks to `scripts/check.mjs`:

1. Hook manifest contains both `baseline-guard.mjs` and
   `compass-update-check.mjs`.
2. Update checker help documents the half-automatic boundary.
3. `--dry-run --force` exits 0 without requiring real plugin CLIs.
4. README, `SKILL.md`, and generated `init-compass.mjs` guidance include the
   automatic plugin update/manual project refresh boundary.

## Open Questions

None for the first implementation. Exact semantic version comparison can be a
future improvement if plugin manager output becomes stable enough to parse.
