# Compass Auto Update Hook Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a low-noise Compass Stop hook helper that can automatically update installed Compass plugins while leaving project rule refresh explicit and manual.

**Architecture:** Add one focused zero-dependency script, `compass-update-check.mjs`, beside the existing Compass scripts. Wire it into the plugin Stop hook after `baseline-guard.mjs`, then document and test the half-automatic boundary: plugin update may run automatically, but `compass-upgrade.mjs` must not run from the hook.

**Tech Stack:** Node.js ESM scripts, JSON plugin manifest, repository smoke checks in `scripts/check.mjs`.

---

## File Structure

- Create `plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs`
  - Owns CLI detection, cache throttling, optional plugin-manager updates, dry-run output, and failure-open behavior.
- Modify `plugins/compass-workflow/hooks/hooks.json`
  - Adds the update checker as a second Stop hook command after `baseline-guard.mjs`.
- Modify `scripts/check.mjs`
  - Adds smoke checks for hook wiring, help text, dry-run behavior, and docs guidance.
- Modify `README.md`
  - Documents the half-automatic hook behavior for users.
- Modify `plugins/compass-workflow/skills/compass-workflow/SKILL.md`
  - Documents the skill-level boundary and reload guidance.
- Modify `plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs`
  - Adds generated project guidance that automatic plugin updates do not automatically refresh project rules.

---

### Task 1: Add Failing Smoke Checks

**Files:**
- Modify: `scripts/check.mjs`
- Test: `npm run check`

- [ ] **Step 1: Add the hook/script smoke checks before the existing hook check**

Insert this block before `runCheck("plugin hook calls bundled baseline guard", () => {`:

```js
runCheck("plugin hook includes Compass update checker", () => {
  const hooks = readJson("plugins/compass-workflow/hooks/hooks.json");
  const commands = hooks.hooks?.Stop?.flatMap((entry) => entry.hooks || []).map((hook) => hook.command) || [];
  if (!commands.includes('node "$CLAUDE_PLUGIN_ROOT/skills/compass-workflow/scripts/baseline-guard.mjs"')) {
    throw new Error("Stop hook must keep bundled baseline-guard.mjs");
  }
  if (!commands.includes('node "$CLAUDE_PLUGIN_ROOT/skills/compass-workflow/scripts/compass-update-check.mjs"')) {
    throw new Error("Stop hook must include bundled compass-update-check.mjs");
  }
  if (!existsSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs"))) {
    throw new Error("bundled compass-update-check.mjs is missing");
  }
  pass("plugin hook includes Compass update checker");
});

runCheck("Compass update checker documents half-automatic boundary", () => {
  const help = spawnSync(
    "node",
    ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs", "--help"],
    { cwd: repoRoot, encoding: "utf8" },
  );
  if (help.status !== 0) throw new Error(`help failed: ${help.stderr || help.stdout}`);
  for (const phrase of ["half-automatic", "does not run compass-upgrade.mjs", "project guidance stays manual"]) {
    if (!help.stdout.includes(phrase) && !help.stderr.includes(phrase)) {
      throw new Error(`update checker help missing boundary phrase: ${phrase}`);
    }
  }
  pass("Compass update checker documents half-automatic boundary");
});

runCheck("Compass update checker dry run is failure-open", () => {
  const result = spawnSync(
    "node",
    [
      "plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs",
      "--force",
      "--dry-run",
      "--cache-ttl-hours",
      "0",
    ],
    {
      cwd: repoRoot,
      input: JSON.stringify({ cwd: repoRoot }),
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: "/usr/bin:/bin",
      },
    },
  );
  if (result.status !== 0) throw new Error(`dry run should exit 0: ${result.stderr || result.stdout}`);
  if (!result.stdout.includes("dry-run")) {
    throw new Error(`dry run should describe intended update commands: ${result.stdout.trim()}`);
  }
  if (result.stdout.includes("compass-upgrade.mjs --root")) {
    throw new Error("dry run should not print project-refresh reminder unless an update command succeeds");
  }
  pass("Compass update checker dry run is failure-open");
});
```

- [ ] **Step 2: Add the documentation smoke check near other docs checks**

Insert this block after `runCheck("semantic Compass entries guide active cuts and post-upgrade reloads", () => { ... });`:

```js
runCheck("Compass auto update docs keep project refresh manual", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const init = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs"), "utf8");
  for (const [name, content] of [
    ["README.md", readme],
    ["SKILL.md", skill],
    ["init-compass.mjs", init],
  ]) {
    for (const phrase of ["自动更新 Compass 插件", "不会自动改写项目规则", "compass-upgrade.mjs --root"]) {
      if (!content.includes(phrase)) {
        throw new Error(`${name} missing Compass auto update boundary: ${phrase}`);
      }
    }
  }
  pass("Compass auto update docs keep project refresh manual");
});
```

- [ ] **Step 3: Run the checks and confirm they fail for the expected missing feature**

Run:

```bash
npm run check
```

Expected: FAIL messages mention missing `compass-update-check.mjs`, missing hook command, or missing auto-update docs. Existing unrelated checks should not be the first failure cause.

---

### Task 2: Implement The Update Checker And Hook

**Files:**
- Create: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs`
- Modify: `plugins/compass-workflow/hooks/hooks.json`
- Test: `node plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs --help`
- Test: `node plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs --force --dry-run --cache-ttl-hours 0`

- [ ] **Step 1: Create the update checker script**

Create `plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs`:

```js
#!/usr/bin/env node
// Compass plugin auto-update helper for Stop hooks.
// Half-automatic by design: may update installed plugins, never project files.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);

function usage() {
  return `Usage: node compass-update-check.mjs [--force] [--dry-run] [--cache-ttl-hours HOURS]

Half-automatic Compass plugin update checker for Stop hooks.
It may run plugin-manager update commands for installed CLIs, but it does not
run compass-upgrade.mjs and project guidance stays manual.

Options:
  --force                  Ignore the cache and check now.
  --dry-run                Print intended commands without executing them.
  --cache-ttl-hours HOURS  Cache successful checks for HOURS. Defaults to 24.
  --help, -h               Show this help.
`;
}

function consumeFlag(name) {
  const index = args.indexOf(name);
  if (index === -1) return false;
  args.splice(index, 1);
  return true;
}

function readArg(name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  args.splice(index, 2);
  return value;
}

function readStdin() {
  return new Promise((resolve) => {
    let raw = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (raw += d));
    process.stdin.on("end", () => resolve(raw));
    setTimeout(() => resolve(raw), 500);
  });
}

async function main() {
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(usage());
    return 0;
  }

  const force = consumeFlag("--force");
  const dryRun = consumeFlag("--dry-run");
  const ttlRaw = readArg("--cache-ttl-hours");
  if (args.length) throw new Error(`Unknown argument: ${args[0]}`);

  const ttlHours = ttlRaw == null ? 24 : Number(ttlRaw);
  if (!Number.isFinite(ttlHours) || ttlHours < 0) throw new Error("--cache-ttl-hours must be a non-negative number");

  const raw = await readStdin();
  let input = {};
  try {
    input = JSON.parse(raw || "{}");
  } catch {
    input = {};
  }
  if (input.stop_hook_active === true) return 0;

  const cwd = resolve(input.cwd || process.cwd());
  const managers = detectManagers();
  if (managers.length === 0) {
    if (dryRun) process.stdout.write("dry-run: no codex or claude plugin CLI found; no update commands would run.\n");
    return 0;
  }

  const cacheKey = createHash("sha1").update(JSON.stringify({ managers: managers.map((m) => m.name).sort() })).digest("hex");
  if (!force && isCached(cacheKey, ttlHours)) return 0;

  let successCount = 0;
  for (const manager of managers) {
    for (const command of manager.commands) {
      if (dryRun) {
        process.stdout.write(`dry-run: ${command.command} ${command.args.join(" ")}\n`);
        continue;
      }
      const result = spawnSync(command.command, command.args, { encoding: "utf8" });
      if (result.status === 0) successCount += 1;
    }
  }

  writeCache(cacheKey);

  if (!dryRun && successCount > 0) {
    process.stderr.write(
      `罗盘更新提醒：已尝试更新 Compass 插件。当前项目规则不会自动改写；如需刷新 AGENTS.md 和模板，请运行 compass-upgrade.mjs --root ${cwd}，或说“罗盘升级这个项目”。\n`,
    );
  }
  return 0;
}

function detectManagers() {
  const managers = [];
  if (commandExists("codex")) {
    managers.push({
      name: "codex",
      commands: [
        { command: "codex", args: ["plugin", "marketplace", "upgrade", "gylc"] },
        { command: "codex", args: ["plugin", "add", "compass-workflow@gylc"] },
      ],
    });
  }
  if (commandExists("claude")) {
    managers.push({
      name: "claude",
      commands: [
        { command: "claude", args: ["plugin", "marketplace", "update", "gylc"] },
        { command: "claude", args: ["plugin", "update", "compass-workflow@gylc"] },
      ],
    });
  }
  return managers;
}

function commandExists(command) {
  const result = spawnSync("sh", ["-lc", `command -v ${command}`], { encoding: "utf8" });
  return result.status === 0;
}

function cachePath(key) {
  return join(tmpdir(), "compass-update-check", `${key}.txt`);
}

function isCached(key, ttlHours) {
  if (ttlHours === 0) return false;
  try {
    const path = cachePath(key);
    if (!existsSync(path)) return false;
    const ageMs = Date.now() - statSync(path).mtimeMs;
    return ageMs < ttlHours * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

function writeCache(key) {
  try {
    const path = cachePath(key);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, `${new Date().toISOString()}\n`);
  } catch {
    // failure-open
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    if (args.includes("--help") || args.includes("-h")) {
      process.stderr.write(`${error.message}\n\n${usage()}`);
    }
    process.exit(0);
  });
```

- [ ] **Step 2: Make the script executable**

Run:

```bash
chmod +x plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs
```

Expected: command exits 0.

- [ ] **Step 3: Wire the update checker into the plugin Stop hook**

Replace `plugins/compass-workflow/hooks/hooks.json` with:

```json
{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PLUGIN_ROOT/skills/compass-workflow/scripts/baseline-guard.mjs\"",
            "timeout": 10,
            "statusMessage": "检查罗盘能力基线漂移"
          },
          {
            "type": "command",
            "command": "node \"$CLAUDE_PLUGIN_ROOT/skills/compass-workflow/scripts/compass-update-check.mjs\"",
            "timeout": 15,
            "statusMessage": "检查罗盘插件更新"
          }
        ]
      }
    ]
  }
}
```

- [ ] **Step 4: Verify script help and dry run**

Run:

```bash
node plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs --help
node plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs --force --dry-run --cache-ttl-hours 0
```

Expected: help includes `half-automatic`, `does not run compass-upgrade.mjs`, and `project guidance stays manual`. Dry-run exits 0 and prints either intended plugin commands or that no CLI was found.

---

### Task 3: Document The Half-Automatic Boundary

**Files:**
- Modify: `README.md`
- Modify: `plugins/compass-workflow/skills/compass-workflow/SKILL.md`
- Modify: `plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs`
- Test: `npm run check`

- [ ] **Step 1: Update README Hook section**

In `README.md`, under `## Hook 兜底`, add this paragraph after the existing Stop hook description:

```markdown
同一个 Stop hook 还会低频检查并尝试自动更新 Compass 插件：它只运行插件管理器的更新命令，不会自动改写项目规则、`AGENTS.md` 或 `docs/compass` 模板。若插件已更新，当前项目要刷新规则时仍需显式运行 `compass-upgrade.mjs --root /path/to/project`，或直接说“罗盘升级这个项目”。
```

- [ ] **Step 2: Update SKILL.md Hook section**

In `plugins/compass-workflow/skills/compass-workflow/SKILL.md`, under `## Hook`, add bullets after the existing hook behavior bullets:

```markdown
- 同一 Stop hook 可低频自动更新 Compass 插件；它只运行插件管理器更新命令，不会自动改写项目规则。
- 自动更新 Compass 插件后，若当前项目要刷新 `AGENTS.md` 和模板，仍需显式运行 `compass-upgrade.mjs --root PROJECT_ROOT` 或说“罗盘升级这个项目”。
```

- [ ] **Step 3: Update generated project workflow guidance**

In `plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs`, add this bullet to both `workflowDoc` and `agentWorkflowSection` execution guidance:

```markdown
- 自动更新 Compass 插件不会自动改写项目规则；需要刷新 `AGENTS.md` 和模板时，显式运行 `compass-upgrade.mjs --root PROJECT_ROOT` 或说“罗盘升级这个项目”。
```

- [ ] **Step 4: Run documentation-targeted check**

Run:

```bash
npm run check
```

Expected: documentation smoke checks pass once Task 1 tests and Task 2 implementation are also complete.

---

### Task 4: Final Verification And Commit

**Files:**
- Verify all touched files.
- Commit only files related to this feature.

- [ ] **Step 1: Run full smoke checks**

Run:

```bash
npm run check
```

Expected: all checks print `ok - ...` and the command exits 0.

- [ ] **Step 2: Inspect git diff**

Run:

```bash
git diff -- plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs plugins/compass-workflow/hooks/hooks.json scripts/check.mjs README.md plugins/compass-workflow/skills/compass-workflow/SKILL.md plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs
git status --short
```

Expected: feature diff contains only auto-update hook changes plus any pre-existing unrelated user changes remain identifiable.

- [ ] **Step 3: Stage only feature files**

Run:

```bash
git add plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs plugins/compass-workflow/hooks/hooks.json scripts/check.mjs README.md plugins/compass-workflow/skills/compass-workflow/SKILL.md plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs docs/superpowers/plans/2026-06-16-compass-auto-update-hook.md
git diff --cached --name-only
```

Expected staged files:

```text
README.md
docs/superpowers/plans/2026-06-16-compass-auto-update-hook.md
plugins/compass-workflow/hooks/hooks.json
plugins/compass-workflow/skills/compass-workflow/SKILL.md
plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs
plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs
scripts/check.mjs
```

If README, SKILL, init, or check already contain unrelated pre-existing edits, inspect the cached diff carefully before committing. Do not include unrelated changes unless the user explicitly approves combining them.

- [ ] **Step 4: Commit feature**

Run:

```bash
git commit -m "feat: 添加罗盘插件自动更新检查"
```

Expected: commit succeeds after staged diff is confirmed to contain only this feature.

---

## Self-Review

- Spec coverage: Task 2 implements the update checker and hook; Task 3 documents the plugin-update/manual-project-refresh boundary; Task 1 and Task 4 cover smoke tests and final verification.
- Placeholder scan: no unfinished placeholder markers remain. Example path variables use concrete labels.
- Type consistency: script flags are consistently `--force`, `--dry-run`, and `--cache-ttl-hours HOURS`; docs consistently state that `compass-upgrade.mjs` remains manual.
