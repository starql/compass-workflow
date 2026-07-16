#!/usr/bin/env node
// Zero-dependency project checks for the Compass Workflow plugin bundle.
import { execFileSync, execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const checks = [];

function pass(name) {
  checks.push({ name, ok: true });
  console.log(`ok - ${name}`);
}

function fail(name, message) {
  checks.push({ name, ok: false, message });
  console.error(`not ok - ${name}`);
  if (message) console.error(`  ${message}`);
}

function readJson(path) {
  return JSON.parse(readFileSync(join(repoRoot, path), "utf8"));
}

function checkJson(path) {
  readJson(path);
  pass(`valid JSON: ${path}`);
}

function runCheck(name, fn) {
  try {
    fn();
  } catch (error) {
    fail(name, error.message);
  }
}

function initGitRepo(root) {
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Compass Check"], { cwd: root });
}

function commitAll(root, message) {
  execFileSync("git", ["add", "."], { cwd: root });
  execFileSync("git", ["commit", "-qm", message], { cwd: root });
}

function escapeSql(value) {
  return String(value).replaceAll("'", "''");
}

function runBaselineGuard(root, args = []) {
  return spawnSync(
    "node",
    ["plugins/compass-workflow/skills/compass-workflow/scripts/baseline-guard.mjs", ...args],
    {
      cwd: repoRoot,
      input: JSON.stringify({ cwd: root }),
      encoding: "utf8",
      env: {
        ...process.env,
        CLAUDE_PLUGIN_ROOT: join(repoRoot, "plugins/compass-workflow"),
      },
    },
  );
}

runCheck("manifest and marketplace JSON parse", () => {
  [
    "package.json",
    ".agents/plugins/marketplace.json",
    ".claude-plugin/marketplace.json",
    "plugins/compass-workflow/.codex-plugin/plugin.json",
    "plugins/compass-workflow/.claude-plugin/plugin.json",
    "plugins/compass-workflow/hooks/hooks.json",
  ].forEach(checkJson);
});

runCheck("release keeps plugin and marketplace versions in sync", () => {
  const pkg = readJson("package.json");
  const codexPlugin = readJson("plugins/compass-workflow/.codex-plugin/plugin.json");
  const claudePlugin = readJson("plugins/compass-workflow/.claude-plugin/plugin.json");
  const claudeMarketplace = readJson(".claude-plugin/marketplace.json");
  const codexMarketplace = readJson(".agents/plugins/marketplace.json");
  const release = readFileSync(join(repoRoot, "scripts/release.mjs"), "utf8");
  const expected = pkg.version;
  const versions = [
    ["Codex plugin", codexPlugin.version],
    ["Claude plugin", claudePlugin.version],
    ["Claude marketplace", claudeMarketplace.plugins?.[0]?.version],
    ["Codex marketplace", codexMarketplace.plugins?.[0]?.version],
  ];
  for (const [name, version] of versions) {
    if (version !== expected) throw new Error(`${name} version ${version || "(missing)"} does not match package ${expected}`);
  }
  if (!release.includes('replaceVersion(".agents/plugins/marketplace.json"')) {
    throw new Error("release script must update Codex marketplace version");
  }
  if (!release.includes('".agents/plugins/marketplace.json"')) {
    throw new Error("release script must stage Codex marketplace version");
  }
  if (!release.includes("git rev-parse --abbrev-ref HEAD")) {
    throw new Error("release script must detect the current branch before pushing");
  }
  if (!release.includes("git push origin ${currentBranch} --tags")) {
    throw new Error("release script must automatically push the release commit and tags");
  }
  pass("release keeps plugin and marketplace versions in sync");
});

runCheck("Codex plugin manifest has required bundle paths", () => {
  const manifest = readJson("plugins/compass-workflow/.codex-plugin/plugin.json");
  if (manifest.name !== "compass-workflow") throw new Error("unexpected plugin name");
  if (manifest.skills !== "./skills/") throw new Error("skills must be ./skills/");
  if (!manifest.interface?.defaultPrompt?.length) {
    throw new Error("interface.defaultPrompt must contain starter prompts");
  }
  if (!existsSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"))) {
    throw new Error("plugin skill is missing SKILL.md");
  }
  pass("Codex plugin manifest has required bundle paths");
});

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
    process.execPath,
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
    process.execPath,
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

runCheck("plugin hook calls bundled baseline guard", () => {
  const hooks = readJson("plugins/compass-workflow/hooks/hooks.json");
  const command = hooks.hooks?.Stop?.[0]?.hooks?.[0]?.command;
  if (command !== 'node "$CLAUDE_PLUGIN_ROOT/skills/compass-workflow/scripts/baseline-guard.mjs"') {
    throw new Error("Stop hook must call bundled baseline-guard.mjs through CLAUDE_PLUGIN_ROOT");
  }
  if (!existsSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/baseline-guard.mjs"))) {
    throw new Error("bundled baseline-guard.mjs is missing");
  }
  pass("plugin hook calls bundled baseline guard");
});

runCheck("skill keeps long-form introduction in root README", () => {
  const skillPath = "plugins/compass-workflow/skills/compass-workflow/SKILL.md";
  const skill = readFileSync(join(repoRoot, skillPath), "utf8");
  const workflow = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/references/workflow.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const lines = skill.trimEnd().split("\n").length;
  if (lines > 400) throw new Error(`SKILL.md should stay concise; got ${lines} lines`);
  if (existsSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/references/introduction.md"))) {
    throw new Error("long-form introduction should live in root README.md, not references/");
  }
  if (!skill.includes("切片") || !workflow.includes("切片")) {
    throw new Error("skill and workflow references should use 切片 as the primary user-facing term");
  }
  if (skill.includes("范围化变更") || workflow.includes("范围化变更")) {
    throw new Error("范围化变更 should not be the primary user-facing term");
  }
  if (readme.includes("## 五个命令")) {
    throw new Error("README should describe natural-language actions, not slash commands");
  }
  for (const phrase of ["新人最短上手路径", "Skill 和项目文件的边界", "在 Codex 和 Claude Code 里怎么用"]) {
    if (!readme.includes(phrase)) throw new Error(`README.md is missing introduction section: ${phrase}`);
  }
  pass("skill keeps long-form introduction in root README");
});

runCheck("personal-use docs describe current quality gate", () => {
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const claude = readFileSync(join(repoRoot, "CLAUDE.md"), "utf8");
  if (!readme.includes("## 个人日常 OK 标准")) {
    throw new Error("README.md should document the current personal-use OK standard");
  }
  for (const phrase of ["npm run check", "compass-doctor.mjs", "compass-baseline-lint.mjs", "不需要为了推广"]) {
    if (!readme.includes(phrase)) throw new Error(`README.md personal OK standard missing: ${phrase}`);
  }
  if (claude.includes("没有测试套件")) {
    throw new Error("CLAUDE.md should not say the repository has no test suite");
  }
  if (!claude.includes("零依赖 smoke checks")) {
    throw new Error("CLAUDE.md should describe the current zero-dependency smoke checks");
  }
  pass("personal-use docs describe current quality gate");
});

runCheck("local worktree directory stays ignored", () => {
  const gitignore = readFileSync(join(repoRoot, ".gitignore"), "utf8");
  if (!gitignore.split(/\r?\n/).includes(".worktrees/")) {
    throw new Error(".gitignore must include .worktrees/ for local feature worktrees");
  }
  execFileSync("git", ["check-ignore", "-q", ".worktrees/foo"], { cwd: repoRoot });
  pass("local worktree directory stays ignored");
});

runCheck("natural-language trigger docs cover baseline lint", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  for (const phrase of ["基线质量", "baseline lint", "可审计"]) {
    if (!skill.includes(phrase)) throw new Error(`SKILL.md missing baseline lint trigger phrase: ${phrase}`);
  }
  for (const phrase of ["自然语言触发方式", "用罗盘检查这个项目的基线质量", "用罗盘 lint 一下基线"]) {
    if (!readme.includes(phrase)) throw new Error(`README.md missing natural-language trigger example: ${phrase}`);
  }
  for (const phrase of ["baseline-guard.mjs --strict", "降频", "提交/发版前强检查"]) {
    if (!readme.includes(phrase) || !skill.includes(phrase)) {
      throw new Error(`README.md and SKILL.md should document strict/low-noise guard behavior: ${phrase}`);
    }
  }
  pass("natural-language trigger docs cover baseline lint");
});

runCheck("docs describe legacy v2 entry compatibility", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  for (const phrase of ["legacy v2", "兼容入口", "workflow.md", "工作流.md"]) {
    if (!readme.includes(phrase)) throw new Error(`README.md missing legacy entry guidance: ${phrase}`);
  }
  for (const phrase of ["legacy v2", "兼容入口"]) {
    if (!skill.includes(phrase)) throw new Error(`SKILL.md missing legacy entry guidance: ${phrase}`);
  }
  const doctorHelp = spawnSync("node", ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--help"], { cwd: repoRoot, encoding: "utf8" });
  if (!doctorHelp.stderr.includes("legacy v2 entry aliases")) {
    throw new Error("doctor help must mention legacy v2 entry alias classification");
  }
  const upgradeHelp = spawnSync("node", ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-upgrade.mjs", "--help"], { cwd: repoRoot, encoding: "utf8" });
  if (!upgradeHelp.stderr.includes("legacy v2 entry aliases")) {
    throw new Error("upgrade help must mention legacy v2 entry alias neutralization");
  }
  pass("docs describe legacy v2 entry compatibility");
});

runCheck("README canonical v2 layout uses Chinese entry filenames", () => {
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const match = readme.match(/## 初始化后的目录结构[\s\S]*?## 日常使用/);
  if (!match) throw new Error("README.md missing initialized layout section");
  const section = match[0];
  for (const phrase of ["工作流.md", "_模板.md"]) {
    if (!section.includes(phrase)) throw new Error(`README.md canonical layout missing: ${phrase}`);
  }
  for (const stalePath of ["workflow.md", "_template.md"]) {
    if (section.includes(stalePath)) {
      throw new Error(`README.md canonical layout should not list legacy path: ${stalePath}`);
    }
  }
  pass("README canonical v2 layout uses Chinese entry filenames");
});

runCheck("Codex natural-language trigger docs state validation boundary", () => {
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  for (const phrase of ["自然语言触发的验收边界", "plugin metadata", "smoke test", "没有独立确定性 router"]) {
    if (!readme.includes(phrase)) throw new Error(`README.md missing Codex trigger validation boundary: ${phrase}`);
  }
  for (const phrase of ["自然语言触发", "依赖 skill / agent prompt 遵守", "没有独立确定性 router"]) {
    if (!skill.includes(phrase)) throw new Error(`SKILL.md missing Codex trigger validation boundary: ${phrase}`);
  }
  pass("Codex natural-language trigger docs state validation boundary");
});

runCheck("semantic Compass entries preserve natural-language triggers", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const init = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs"), "utf8");
  for (const [name, content] of [
    ["README.md", readme],
    ["SKILL.md", skill],
    ["init-compass.mjs", init],
  ]) {
    for (const phrase of ["罗盘接入", "罗盘开工", "罗盘收工", "对话分析"]) {
      if (!content.includes(phrase)) throw new Error(`${name} missing semantic Compass entry: ${phrase}`);
    }
    for (const phrase of ["条件执行", "可跳过", "自然语言触发"]) {
      if (!content.includes(phrase)) throw new Error(`${name} missing semantic entry boundary: ${phrase}`);
    }
  }
  for (const phrase of ["使用罗盘初始化这个项目", "给 <模块> 建立能力基线", "同步 <模块> 的基线", "导出这些 Codex 会话并分析罗盘使用情况"]) {
    if (!readme.includes(phrase)) throw new Error(`README.md should preserve legacy natural-language trigger: ${phrase}`);
  }
  pass("semantic Compass entries preserve natural-language triggers");
});

runCheck("semantic Compass entries guide active cuts and post-upgrade reloads", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const init = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs"), "utf8");
  for (const [name, content] of [
    ["README.md", readme],
    ["SKILL.md", skill],
    ["init-compass.mjs", init],
  ]) {
    for (const phrase of ["active cut", "推荐继续项", "新开会话", "重启 Codex"]) {
      if (!content.includes(phrase)) throw new Error(`${name} missing active-cut or reload guidance: ${phrase}`);
    }
  }
  for (const phrase of ["不要暴露内部缓存路径", "本地可用的罗盘能力"]) {
    if (!skill.includes(phrase)) throw new Error(`SKILL.md missing skill fallback wording guidance: ${phrase}`);
  }
  pass("semantic Compass entries guide active cuts and post-upgrade reloads");
});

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

runCheck("Compass does not manage external global plans", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const scriptsDir = join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts");
  for (const script of ["compass-scan-plans.mjs", "compass-import-plan.mjs"]) {
    if (existsSync(join(scriptsDir, script))) {
      throw new Error(`external global plan script should not exist: ${script}`);
    }
  }
  for (const [name, content] of [
    ["README.md", readme],
    ["SKILL.md", skill],
  ]) {
    for (const phrase of ["compass-scan-plans", "compass-import-plan", "~/.claude/plans", "~/.codex/plans", "外部方案"]) {
      if (content.includes(phrase)) throw new Error(`${name} should not mention external global plan management: ${phrase}`);
    }
  }
  pass("Compass does not manage external global plans");
});

runCheck("Compass workflow documents release preflight and commit boundary", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const init = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs"), "utf8");
  for (const [name, content] of [
    ["README.md", readme],
    ["SKILL.md", skill],
    ["init-compass.mjs", init],
  ]) {
    for (const phrase of ["外部服务", "非敏感形状校验", "配置存在", "实际连通", "多主题", "提交边界", "工作区干净"]) {
      if (!content.includes(phrase)) throw new Error(`${name} missing release preflight or commit boundary guidance: ${phrase}`);
    }
  }
  pass("Compass workflow documents release preflight and commit boundary");
});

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

runCheck("Compass workflow documents project rules skeleton", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const init = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs"), "utf8");
  for (const [name, content] of [
    ["README.md", readme],
    ["SKILL.md", skill],
    ["init-compass.mjs", init],
  ]) {
    for (const phrase of ["项目规则", "项目概览", "常用命令", "验证策略", "外部服务与密钥", "模块与基线映射", "业务术语", "禁止事项", "提交与工作区"]) {
      if (!content.includes(phrase)) throw new Error(`${name} missing project rules skeleton guidance: ${phrase}`);
    }
  }
  pass("Compass workflow documents project rules skeleton");
});

runCheck("Compass workflow documents project rules fill command", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  for (const [name, content] of [
    ["README.md", readme],
    ["SKILL.md", skill],
  ]) {
    for (const phrase of ["罗盘补项目规则", "compass-project-rules.mjs", "已验证", "推断", "待确认", "不覆盖已有项目规则"]) {
      if (!content.includes(phrase)) throw new Error(`${name} missing project rules fill guidance: ${phrase}`);
    }
  }
  pass("Compass workflow documents project rules fill command");
});

runCheck("docs describe AGENTS agent workflow block", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  for (const phrase of ["compass-agent-workflow", "罗盘自动调用流程", "任务分级", "项目事实规则", "sync 状态", "后续动作"]) {
    if (!readme.includes(phrase)) throw new Error(`README.md missing AGENTS workflow guidance: ${phrase}`);
    if (!skill.includes(phrase)) throw new Error(`SKILL.md missing AGENTS workflow guidance: ${phrase}`);
  }
  pass("docs describe AGENTS agent workflow block");
});

runCheck("Compass workflow documents default execution principles", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const init = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs"), "utf8");
  for (const [name, content] of [
    ["SKILL.md", skill],
    ["README.md", readme],
    ["init-compass.mjs", init],
  ]) {
    for (const phrase of ["默认执行原则", "先想清楚再动手", "先定边界", "只改必要部分", "优先简单方案", "优先最小相关验证"]) {
      if (!content.includes(phrase)) throw new Error(`${name} missing default execution principle: ${phrase}`);
    }
    if (content.includes("如果 200 行可以写成 50 行，重写它")) {
      throw new Error(`${name} should not encourage broad rewrite-by-size rules`);
    }
  }
  pass("Compass workflow documents default execution principles");
});

runCheck("sync policy docs keep routine work low-noise", () => {
  const skill = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/SKILL.md"), "utf8");
  const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
  const init = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs"), "utf8");
  const newBaseline = readFileSync(join(repoRoot, "plugins/compass-workflow/skills/compass-workflow/scripts/compass-new-baseline.mjs"), "utf8");
  for (const [name, content] of [
    ["SKILL.md", skill],
    ["README.md", readme],
    ["init-compass.mjs", init],
    ["compass-new-baseline.mjs", newBaseline],
  ]) {
    for (const phrase of ["改变基线断言", "延迟同步", "小 bug"]) {
      if (!content.includes(phrase)) throw new Error(`${name} missing low-noise sync phrase: ${phrase}`);
    }
  }
  for (const [name, content] of [
    ["init-compass.mjs", init],
    ["compass-new-baseline.mjs", newBaseline],
  ]) {
    for (const phrase of ["本模块每次改动落地后，必须", "修改本模块后必须同步更新本文件"]) {
      if (content.includes(phrase)) {
        throw new Error(`${name} should not require sync after every tiny module edit`);
      }
    }
  }
  pass("sync policy docs keep routine work low-noise");
});

runCheck("codex thread exporter writes raw json and markdown", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-thread-export-"));
  try {
    const codexHome = join(root, ".codex");
    const sqliteDir = join(codexHome, "sqlite");
    const sessionDir = join(codexHome, "sessions", "2026", "06", "13");
    const outDir = join(root, "exports");
    const threadId = "019etest-thread-export";
    const rolloutPath = join(sessionDir, `rollout-2026-06-13T10-00-00-${threadId}.jsonl`);
    mkdirSync(sqliteDir, { recursive: true });
    mkdirSync(sessionDir, { recursive: true });
    writeFileSync(
      rolloutPath,
      [
        JSON.stringify({ timestamp: "2026-06-13T02:00:00.000Z", type: "session_meta", payload: { id: threadId, cwd: "/tmp/project" } }),
        JSON.stringify({ timestamp: "2026-06-13T02:00:01.000Z", type: "user_message", payload: { text: "用罗盘看一下这个模块" } }),
        JSON.stringify({ timestamp: "2026-06-13T02:00:02.000Z", type: "agent_message", payload: { text: "我会先读基线再写切片。" } }),
      ].join("\n") + "\n",
    );
    execFileSync("sqlite3", [
      join(sqliteDir, "state_5.sqlite"),
      [
        "create table threads (id text primary key, rollout_path text not null, title text not null, cwd text not null, created_at integer not null, updated_at integer not null, preview text not null default '');",
        `insert into threads (id, rollout_path, title, cwd, created_at, updated_at, preview) values ('${threadId}', '${escapeSql(rolloutPath)}', '导出测试线程', '/tmp/project', 1781325600, 1781325602, 'preview');`,
      ].join(" "),
    ]);
    const result = spawnSync(
      "node",
      ["scripts/codex-thread-export.mjs", "--codex-home", codexHome, "--out", outDir, threadId],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`exporter failed: ${result.stderr || result.stdout}`);
    for (const path of [
      "index.json",
      "summary.md",
      `${threadId}.jsonl`,
      `${threadId}.json`,
      `${threadId}.md`,
    ]) {
      if (!existsSync(join(outDir, path))) throw new Error(`missing export file: ${path}`);
    }
    const exported = JSON.parse(readFileSync(join(outDir, `${threadId}.json`), "utf8"));
    if (exported.id !== threadId) throw new Error("exported JSON has wrong thread id");
    if (exported.events.length !== 3) throw new Error(`expected 3 events, got ${exported.events.length}`);
    const markdown = readFileSync(join(outDir, `${threadId}.md`), "utf8");
    if (!markdown.includes("导出测试线程") || !markdown.includes("用罗盘看一下这个模块")) {
      throw new Error("markdown export missed title or message text");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("codex thread exporter writes raw json and markdown");
});

runCheck("codex thread exporter can analyze Compass usage", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-thread-analyze-"));
  try {
    const codexHome = join(root, ".codex");
    const sqliteDir = join(codexHome, "sqlite");
    const sessionDir = join(codexHome, "sessions", "2026", "06", "13");
    const outDir = join(root, "exports");
    const threadId = "019etest-thread-analyze";
    const rolloutPath = join(sessionDir, `rollout-2026-06-13T10-10-00-${threadId}.jsonl`);
    mkdirSync(sqliteDir, { recursive: true });
    mkdirSync(sessionDir, { recursive: true });
    writeFileSync(
      rolloutPath,
      [
        JSON.stringify({ timestamp: "2026-06-13T02:10:00.000Z", type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "修一个按钮样式" }] } }),
        JSON.stringify({ timestamp: "2026-06-13T02:10:01.000Z", type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "罗盘提醒：样式模块有源码改动，能力基线尚未同步。" }] } }),
        JSON.stringify({ timestamp: "2026-06-13T02:10:02.000Z", type: "response_item", payload: { type: "message", role: "assistant", content: [{ type: "output_text", text: "我会同步基线并归档 cut。" }] } }),
      ].join("\n") + "\n",
    );
    execFileSync("sqlite3", [
      join(sqliteDir, "state_5.sqlite"),
      [
        "create table threads (id text primary key, rollout_path text not null, title text not null, cwd text not null, created_at integer not null, updated_at integer not null, preview text not null default '');",
        `insert into threads (id, rollout_path, title, cwd, created_at, updated_at, preview) values ('${threadId}', '${escapeSql(rolloutPath)}', '罗盘分析测试线程', '/tmp/project', 1781326200, 1781326202, 'preview');`,
      ].join(" "),
    ]);
    const result = spawnSync(
      "node",
      ["scripts/codex-thread-export.mjs", "--codex-home", codexHome, "--out", outDir, "--analyze-compass", threadId],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`exporter failed: ${result.stderr || result.stdout}`);
    const reportPath = join(outDir, "compass-usage-analysis.md");
    if (!existsSync(reportPath)) throw new Error("missing Compass analysis report");
    const report = readFileSync(reportPath, "utf8");
    for (const phrase of ["罗盘实际使用情况", "hook 提醒", "优化建议"]) {
      if (!report.includes(phrase)) throw new Error(`analysis report missing: ${phrase}`);
    }
    const help = spawnSync("node", ["scripts/codex-thread-export.mjs", "--help"], { cwd: repoRoot, encoding: "utf8" });
    if (!help.stderr.includes("read-only") || !help.stderr.includes("writes only to") || !help.stderr.includes("--analyze-compass")) {
      throw new Error("thread exporter help must clarify read-only/export-only boundary");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("codex thread exporter can analyze Compass usage");
});

runCheck("compass upgrade refreshes project guidance", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-upgrade-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root, "--claude-link"],
      { cwd: repoRoot, stdio: "pipe" },
    );
    writeFileSync(
      join(root, "AGENTS.md"),
      "# AGENTS.md\n\n## 项目命令\n\n- 项目事实规则保留。\n\n<!-- compass-agent-workflow:start -->\n旧协作流程\n<!-- compass-agent-workflow:end -->\n\n<!-- compass-workflow:start -->\n## 罗盘工作流 / 能力基线\n\n3. 改动落地后，必须 `/同步 <模块>` 回写基线并归档 plan。\n<!-- compass-workflow:end -->\n",
    );
    writeFileSync(join(root, "CLAUDE.md"), "# CLAUDE.md\n\n旧规则\n");
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-upgrade.mjs", "--root", root, "--skip-plugin-update"],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`upgrade failed: ${result.stderr || result.stdout}`);
    if (!result.stdout.includes("Mutates project guidance") || !result.stdout.includes("doctor verification")) {
      throw new Error(`upgrade output must clarify mutating boundary and doctor verification: ${result.stdout}`);
    }
    if (!result.stdout.includes("新开会话") || !result.stdout.includes("重启 Codex")) {
      throw new Error(`upgrade output must explain post-upgrade reload guidance: ${result.stdout}`);
    }
    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    const claude = readFileSync(join(root, "CLAUDE.md"), "utf8");
    if (agents.includes("改动落地后，必须")) throw new Error("old sync rule was not replaced");
    if (!agents.includes("改变基线断言")) throw new Error("new sync policy missing from AGENTS.md");
    if (!agents.includes("<!-- compass-agent-workflow:start -->")) throw new Error("AGENTS.md missing agent workflow block after upgrade");
    if (!agents.includes("罗盘自动调用流程") || !agents.includes("罗盘接入") || !agents.includes("罗盘开工") || !agents.includes("罗盘收工") || !agents.includes("对话分析") || !agents.includes("任务分级") || !agents.includes("sync 状态") || !agents.includes("commit 状态") || !agents.includes("后续动作") || !agents.includes("优先最小相关验证")) {
      throw new Error("agent workflow block should define task tiers and completion report format");
    }
    if (agents.includes("是否需要 sync：是/否")) {
      throw new Error("agent workflow block should not use ambiguous old sync report format");
    }
    if (!agents.includes("项目事实规则保留")) throw new Error("upgrade should preserve project-specific AGENTS.md content");
    for (const phrase of ["## 项目规则", "### 项目概览", "### 常用命令", "### 验证策略", "### 外部服务与密钥", "### 模块与基线映射", "### 业务术语", "### 禁止事项", "### 提交与工作区"]) {
      if (!agents.includes(phrase)) throw new Error(`upgrade should add project rules skeleton when missing: ${phrase}`);
    }
    if (!claude.includes("@AGENTS.md")) throw new Error("CLAUDE.md should reference AGENTS.md after upgrade");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass upgrade refreshes project guidance");
});

runCheck("compass upgrade neutralizes legacy v2 entry aliases", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-upgrade-aliases-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    writeFileSync(join(root, "docs/compass/workflow.md"), "# 旧工作流\n\n3. 改动落地后，必须 `/sync` 回写基线。\n");
    writeFileSync(join(root, "docs/compass/baselines/_template.md"), "> 本模块每次改动落地后，必须 `/sync <模块>` 同步更新本文件。\n");
    writeFileSync(join(root, "docs/compass/cuts/_template.md"), "### 阶段 N · 回写基线\n- [ ] `/sync <模块>`：更新基线对应条目，归档本 plan。\n");
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-upgrade.mjs", "--root", root, "--skip-plugin-update"],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`upgrade failed: ${result.stderr || result.stdout}`);
    if (!result.stdout.includes("legacy alias neutralized")) {
      throw new Error(`upgrade output should list neutralized legacy aliases: ${result.stdout.trim()}`);
    }
    for (const path of [
      "docs/compass/workflow.md",
      "docs/compass/baselines/_template.md",
      "docs/compass/cuts/_template.md",
    ]) {
      const content = readFileSync(join(root, path), "utf8");
      if (content.includes("改动落地后，必须") || content.includes("每次改动落地后，必须")) {
        throw new Error(`${path} still contains stale hard-sync policy`);
      }
      if (!content.includes("兼容入口") || !content.includes("_模板.md") && path.includes("_template")) {
        throw new Error(`${path} should become a clear legacy alias instead of another source of truth`);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass upgrade neutralizes legacy v2 entry aliases");
});

runCheck("compass doctor classifies legacy v2 entry aliases", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-doctor-aliases-"));
  try {
    mkdirSync(join(root, "docs/compass/baselines"), { recursive: true });
    mkdirSync(join(root, "docs/compass/cuts/archive"), { recursive: true });
    mkdirSync(join(root, "docs/compass/surveys"), { recursive: true });
    mkdirSync(join(root, "docs/compass/audits"), { recursive: true });
    mkdirSync(join(root, "docs/compass/goals/archive"), { recursive: true });
    writeFileSync(join(root, "docs/compass/index.md"), "# Compass Index\n");
    writeFileSync(join(root, "docs/compass/workflow.md"), "# 旧工作流\n\n3. 改动落地后，必须 `/sync` 回写基线。\n");
    writeFileSync(join(root, "docs/compass/baselines/_template.md"), "> 本模块每次改动落地后，必须 `/sync <模块>` 同步更新本文件。\n");
    writeFileSync(join(root, "docs/compass/cuts/_template.md"), "# cut template\n");
    writeFileSync(join(root, "docs/compass/goals/_模板.md"), "# goal template\n");
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`doctor should warn about legacy aliases, not fail layout: ${result.stdout}`);
    if (result.stdout.includes("ERROR missing docs/compass/工作流.md")) {
      throw new Error(`doctor should not fail missing canonical workflow when legacy alias exists: ${result.stdout.trim()}`);
    }
    if (!result.stdout.includes("legacy Compass v2 entry")) {
      throw new Error(`doctor should classify legacy aliases clearly: ${result.stdout.trim()}`);
    }
    if (!result.stdout.includes("stale sync policy")) {
      throw new Error(`doctor should still scan stale policy inside legacy aliases: ${result.stdout.trim()}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass doctor classifies legacy v2 entry aliases");
});

runCheck("compass doctor reports healthy initialized repo", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-doctor-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`doctor failed: ${result.stderr || result.stdout}`);
    if (!result.stdout.includes("Compass doctor: healthy")) {
      throw new Error(`unexpected doctor output: ${result.stdout.trim()}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass doctor reports healthy initialized repo");
});

runCheck("compass doctor warns when AGENTS agent workflow block is missing", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-doctor-agent-workflow-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    writeFileSync(
      join(root, "AGENTS.md"),
      agents.replace(/<!-- compass-agent-workflow:start -->[\s\S]*?<!-- compass-agent-workflow:end -->\n\n?/, ""),
    );
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`doctor should warn, not fail: ${result.stdout}`);
    if (!result.stdout.includes("missing compass-agent-workflow block")) {
      throw new Error(`doctor should report missing agent workflow block: ${result.stdout.trim()}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass doctor warns when AGENTS agent workflow block is missing");
});

runCheck("compass doctor warns when project rules skeleton is missing", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-doctor-project-rules-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    writeFileSync(
      join(root, "AGENTS.md"),
      agents.replace(/\n\n## 项目规则[\s\S]*?(?=\n\n<!-- compass-workflow:start -->|\n\n<!-- compass-agent-workflow:start -->|$)/, ""),
    );
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`doctor should warn, not fail: ${result.stdout}`);
    if (!result.stdout.includes("missing project rules skeleton")) {
      throw new Error(`doctor should warn about missing project rules skeleton: ${result.stdout.trim()}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass doctor warns when project rules skeleton is missing");
});

runCheck("compass upgrade completes partial project rules skeleton", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-upgrade-partial-project-rules-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    writeFileSync(
      join(root, "AGENTS.md"),
      agents.replace(
        /\n\n## 项目规则[\s\S]*?(?=\n\n<!-- compass-workflow:start -->|\n\n<!-- compass-agent-workflow:start -->|$)/,
        "\n\n## 项目规则\n\n- 手工规则保留。\n",
      ),
    );
    const before = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (!before.stdout.includes("missing project rules skeleton")) {
      throw new Error(`doctor should warn before upgrade: ${before.stdout.trim()}`);
    }
    const upgrade = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-upgrade.mjs", "--root", root, "--skip-plugin-update"],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (upgrade.status !== 0) throw new Error(`upgrade failed: ${upgrade.stderr || upgrade.stdout}`);
    const after = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (after.stdout.includes("missing project rules skeleton")) {
      throw new Error(`upgrade should complete project rules skeleton: ${after.stdout.trim()}`);
    }
    const next = readFileSync(join(root, "AGENTS.md"), "utf8");
    if (!next.includes("- 手工规则保留。")) throw new Error("upgrade should preserve existing project rules");
    for (const phrase of ["### 项目概览", "### 常用命令", "### 验证策略", "### 外部服务与密钥", "### 模块与基线映射", "### 业务术语", "### 禁止事项", "### 提交与工作区"]) {
      if (!next.includes(phrase)) throw new Error(`upgrade should append missing project rules heading: ${phrase}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass upgrade completes partial project rules skeleton");
});

runCheck("compass project-rules fills inferred project facts", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-project-rules-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify(
        {
          scripts: {
            dev: "vite --host 0.0.0.0",
            test: "vitest run",
            build: "vue-tsc -b && vite build",
            "deploy:test": "node scripts/deploy-cos.mjs --mode test",
          },
          dependencies: { vue: "^3.5.0" },
          devDependencies: { vitest: "^3.0.0", vite: "^8.0.0" },
        },
        null,
        2,
      ),
    );
    writeFileSync(join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
    writeFileSync(join(root, "README.md"), "# ai-upload\n\n## COS 发布\n\n使用 pnpm deploy:test 发布。\n");
    writeFileSync(
      join(root, "docs/compass/baselines/quality-build.md"),
      "# quality-build\n\n<!-- baseline-id: quality-build -->\n<!-- baseline-paths: package.json, scripts/deploy-cos.mjs -->\n<!-- verified-at: 2026-06-16 -->\n<!-- code-anchor: none -->\n",
    );
    const agentsBefore = readFileSync(join(root, "AGENTS.md"), "utf8");
    writeFileSync(join(root, "AGENTS.md"), agentsBefore.replace("### 禁止事项\n- 不要：", "### 禁止事项\n- 不要：提交真实密钥"));
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-project-rules.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`project-rules failed: ${result.stderr || result.stdout}`);
    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    for (const phrase of [
      "<!-- compass-project-rules:auto:start -->",
      "[已验证] `pnpm test`",
      "[已验证] `pnpm build`",
      "[已验证] `pnpm deploy:test`",
      "[推断] focused 测试可用",
      "[已验证] `quality-build`",
      "[待确认]",
      "提交真实密钥",
    ]) {
      if (!agents.includes(phrase)) throw new Error(`project rules output missing: ${phrase}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass project-rules fills inferred project facts");
});

runCheck("compass doctor warns about stale sync policy", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-doctor-stale-policy-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    writeFileSync(
      join(root, "AGENTS.md"),
      "# AGENTS.md\n\n<!-- compass-workflow:start -->\n3. 改动落地后，必须 `/同步 <模块>` 回写基线并归档 plan。\n<!-- compass-workflow:end -->\n",
    );
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`doctor should warn, not fail: ${result.stdout || result.stderr}`);
    if (!result.stdout.includes("stale sync policy")) {
      throw new Error(`doctor missed stale sync policy warning: ${result.stdout.trim()}`);
    }
    if (!result.stdout.includes("doctor is read-only") || !result.stdout.includes("compass-upgrade.mjs")) {
      throw new Error(`doctor warning should point to upgrade without implying mutation: ${result.stdout.trim()}`);
    }
    const help = spawnSync("node", ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--help"], { cwd: repoRoot, encoding: "utf8" });
    if (!help.stderr.includes("Read-only health check") || !help.stderr.includes("does not modify project files")) {
      throw new Error("doctor help must clarify read-only boundary");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass doctor warns about stale sync policy");
});

runCheck("compass new-cut creates active cut with module marker", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-new-cut-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    const result = spawnSync(
      "node",
      [
        "plugins/compass-workflow/skills/compass-workflow/scripts/compass-new-cut.mjs",
        "--root",
        root,
        "--module",
        "支付模块",
        "--topic",
        "退款状态同步",
      ],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`new-cut failed: ${result.stderr || result.stdout}`);
    const match = result.stdout.match(/Created (.+\.md)/);
    if (!match) throw new Error(`new-cut did not print created path: ${result.stdout.trim()}`);
    const cutPath = join(root, match[1]);
    const content = readFileSync(cutPath, "utf8");
    if (!content.includes("<!-- baseline-module: 支付模块 -->")) {
      throw new Error("cut is missing baseline-module marker");
    }
    if (!content.includes("## 验收清单")) throw new Error("cut is missing acceptance checklist");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass new-cut creates active cut with module marker");
});

runCheck("compass new-goal creates draft with required metadata", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-new-goal-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    const result = spawnSync(
      "node",
      [
        "plugins/compass-workflow/skills/compass-workflow/scripts/compass-new-goal.mjs",
        "--root",
        root,
        "--module",
        "支付模块",
        "--goal",
        "权限体系",
        "--baseline",
        "payments",
      ],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`new-goal failed: ${result.stderr || result.stdout}`);
    const match = result.stdout.match(/Created (.+\.md)/);
    if (!match) throw new Error(`new-goal did not print created path: ${result.stdout.trim()}`);
    const content = readFileSync(join(root, match[1]), "utf8");
    for (const phrase of [
      "goal-id:",
      "based-on-baseline: payments",
      "<!-- module: 支付模块 -->",
      "<!-- status: active -->",
      "## 基线差距分析",
      "## 切片执行记录",
      "## 验收标准",
      "## 完成宣告",
      "规划目标 ≠ 切片目标",
    ]) {
      if (!content.includes(phrase)) throw new Error(`goal missing ${phrase}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass new-goal creates draft with required metadata");
});

runCheck("compass new-cut with --goal adds goal-id marker", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-new-cut-goal-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    const result = spawnSync(
      "node",
      [
        "plugins/compass-workflow/skills/compass-workflow/scripts/compass-new-cut.mjs",
        "--root",
        root,
        "--module",
        "支付模块",
        "--topic",
        "权限中间件",
        "--goal",
        "user-rbac",
      ],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`new-cut with goal failed: ${result.stderr || result.stdout}`);
    const match = result.stdout.match(/Created (.+\.md)/);
    if (!match) throw new Error(`new-cut did not print created path: ${result.stdout.trim()}`);
    const content = readFileSync(join(root, match[1]), "utf8");
    if (!content.includes("<!-- goal-id: user-rbac -->")) {
      throw new Error("cut with --goal is missing goal-id marker");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass new-cut with --goal adds goal-id marker");
});

runCheck("compass doctor checks goals directory and metadata", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-doctor-goals-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    mkdirSync(join(root, "docs/compass/goals"), { recursive: true });
    writeFileSync(
      join(root, "docs/compass/goals/test-goal.md"),
      "# 规划目标：test\n<!-- goal-id: test -->\n<!-- based-on-baseline: test-baseline -->\n<!-- status: active -->\n",
    );
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`doctor should pass with valid goal: ${result.stdout || result.stderr}`);
    // Now test with missing metadata
    writeFileSync(
      join(root, "docs/compass/goals/incomplete.md"),
      "# 规划目标：incomplete\n",
    );
    const result2 = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (!result2.stdout.includes("missing goal-id") && !result2.stdout.includes("missing based-on-baseline")) {
      throw new Error(`doctor should warn about incomplete goal metadata: ${result2.stdout.trim()}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass doctor checks goals directory and metadata");
});

runCheck("compass new-baseline creates draft with required metadata", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-new-baseline-"));
  try {
    initGitRepo(root);
    mkdirSync(join(root, "src/payments"), { recursive: true });
    writeFileSync(join(root, "src/payments/index.js"), "export const ok = true;\n");
    commitAll(root, "init");
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    const result = spawnSync(
      "node",
      [
        "plugins/compass-workflow/skills/compass-workflow/scripts/compass-new-baseline.mjs",
        "--root",
        root,
        "--module",
        "支付模块",
        "--paths",
        "src/payments",
      ],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`new-baseline failed: ${result.stderr || result.stdout}`);
    const match = result.stdout.match(/Created (.+\.md)/);
    if (!match) throw new Error(`new-baseline did not print created path: ${result.stdout.trim()}`);
    const content = readFileSync(join(root, match[1]), "utf8");
    for (const phrase of [
      "baseline-id:",
      "baseline-paths: src/payments",
      "verified-at:",
      "code-anchor:",
      "## 二、技术节点",
      "## 六、依赖与边界",
      "## 不写入本基线",
    ]) {
      if (!content.includes(phrase)) throw new Error(`baseline missing ${phrase}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass new-baseline creates draft with required metadata");
});

runCheck("compass baseline-lint reports weak and strong baselines", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-baseline-lint-"));
  try {
    initGitRepo(root);
    mkdirSync(join(root, "docs/compass/baselines"), { recursive: true });
    mkdirSync(join(root, "src/payments"), { recursive: true });
    writeFileSync(join(root, "src/payments/index.js"), "export const ok = true;\n");
    writeFileSync(
      join(root, "docs/compass/baselines/weak.md"),
      "# weak\n<!-- baseline-paths: src/missing -->\n<!-- verified-at: 2026-06-10 -->\n<!-- code-anchor: none -->\n\n## 模块定位\n\n- \n",
    );
    const weak = spawnSync(
      "node",
      [
        "plugins/compass-workflow/skills/compass-workflow/scripts/compass-baseline-lint.mjs",
        "--root",
        root,
      ],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (weak.status === 0) throw new Error("weak baseline should fail lint");
    if (!weak.stdout.includes("ERROR") || !weak.stdout.includes("placeholder")) {
      throw new Error(`weak baseline output missed expected error: ${weak.stdout.trim()}`);
    }
    if (!weak.stdout.includes("baseline path does not exist")) {
      throw new Error(`weak baseline output missed missing path warning: ${weak.stdout.trim()}`);
    }

    rmSync(join(root, "docs/compass/baselines/weak.md"), { force: true });
    writeFileSync(
      join(root, "docs/compass/baselines/payments.md"),
      `# payments 能力基线

<!-- baseline-id: payments -->
<!-- baseline-paths: src/payments -->
<!-- verified-at: 2026-06-10 -->
<!-- code-anchor: none -->

## 模块定位

支付模块处理订单付款入口，主要入口是 src/payments/index.js。

## 一、对外能力

- 导出付款服务供订单流程调用。

## 二、技术节点

| 节点 | 路径 | 当前职责 | 改动风险 |
|---|---|---|---|
| 付款入口 | src/payments/index.js | 导出付款服务 | 改动会影响订单付款契约 |

只放稳定关键节点，不放完整文件树。

## 三、行为契约

**正常路径：**
- 当订单提交付款请求 → 应返回付款处理结果 [可测]

**失败 / 边界：**
- 当付款服务不可用 → 应返回明确失败状态 [可测]

**明确未保证：**
- 不保证跨境支付通道。

## 四、当前实现状态与差距

1. **付款处理已接入订单流程** → **当前代码通过 src/payments/index.js 暴露入口**。

## 五、数据模型与持久化

- PaymentResult 包含状态和错误信息。

## 六、依赖与边界

- 当前不直接依赖外部支付网关；调用方负责通道适配。

## 七、关键历史决策

1. **保留同步入口** - 个人项目当前无需异步队列。

## 八、技术债 / 脆弱点清单

1. 错误分类较粗 - 后续审计时再拆。

## 不写入本基线

- 本轮完成了什么。
- 下一步计划。
- cut 任务列表。
- 临时 QA 截图和人工待判断。
- 已解决且不再影响维护的历史问题。
- 大段源码索引或完整文件树。
`,
    );
    const strong = spawnSync(
      "node",
      [
        "plugins/compass-workflow/skills/compass-workflow/scripts/compass-baseline-lint.mjs",
        "--root",
        root,
      ],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (strong.status !== 0) throw new Error(`strong baseline should pass lint: ${strong.stdout || strong.stderr}`);
    if (!strong.stdout.includes("Compass baseline lint: healthy")) {
      throw new Error(`unexpected strong baseline output: ${strong.stdout.trim()}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass baseline-lint reports weak and strong baselines");
});

runCheck("compass doctor includes baseline quality warnings", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-doctor-lint-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    mkdirSync(join(root, "src/payments"), { recursive: true });
    writeFileSync(join(root, "src/payments/index.js"), "export const ok = true;\n");
    writeFileSync(
      join(root, "docs/compass/baselines/payments.md"),
      "# payments\n<!-- baseline-paths: src/payments -->\n<!-- verified-at: 2026-06-10 -->\n<!-- code-anchor: none -->\n\n## 模块定位\n\n- \n",
    );
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status === 0) throw new Error(`doctor should fail on baseline quality errors: ${result.stdout}`);
    if (!result.stdout.includes("Compass doctor: error")) {
      throw new Error(`doctor did not report error: ${result.stdout.trim()}`);
    }
    if (!result.stdout.includes("baseline quality")) {
      throw new Error(`doctor output missed baseline quality warning: ${result.stdout.trim()}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass doctor includes baseline quality warnings");
});

runCheck("compass doctor recommends old baseline structure upgrade", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-doctor-structure-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      { cwd: repoRoot, stdio: "pipe" },
    );
    mkdirSync(join(root, "src/payments"), { recursive: true });
    writeFileSync(join(root, "src/payments/index.js"), "export const ok = true;\n");
    writeFileSync(
      join(root, "docs/compass/baselines/payments.md"),
      `# payments 能力基线

<!-- baseline-id: payments -->
<!-- baseline-paths: src/payments -->
<!-- verified-at: 2026-06-10 -->
<!-- code-anchor: none -->

## 模块定位

支付模块处理订单付款入口，主要入口是 src/payments/index.js。

## 一、对外能力

- 导出付款服务供订单流程调用。

## 二、行为契约

**正常路径：**
- 当订单提交付款请求 → 应返回付款处理结果 [可测]

**失败 / 边界：**
- 当付款服务不可用 → 应返回明确失败状态 [可测]

**明确未保证：**
- 不保证跨境支付通道。

## 三、当前实现状态与差距

1. **付款处理已接入订单流程** → **当前代码通过 src/payments/index.js 暴露入口**。

## 四、数据模型

- PaymentResult 包含状态和错误信息。

## 五、关键历史决策

1. **保留同步入口** - 个人项目当前无需异步队列。

## 六、技术债 / 脆弱点清单

1. 错误分类较粗 - 后续审计时再拆。
`,
    );
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`old structure should be a warning, not an error: ${result.stdout}`);
    if (!result.stdout.includes("Compass doctor: warning")) {
      throw new Error(`doctor did not report warning: ${result.stdout.trim()}`);
    }
    for (const phrase of ["旧版基线结构", "用罗盘升级旧基线结构", "先创建切片"]) {
      if (!result.stdout.includes(phrase)) {
        throw new Error(`doctor output missed old structure guidance "${phrase}": ${result.stdout.trim()}`);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass doctor recommends old baseline structure upgrade");
});

runCheck("compass survey-stats reports objective project signals", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-survey-stats-"));
  try {
    initGitRepo(root);
    mkdirSync(join(root, "src"), { recursive: true });
    mkdirSync(join(root, "tests"), { recursive: true });
    writeFileSync(join(root, "src/app.js"), "const a = 1;\n");
    writeFileSync(join(root, "src/large.js"), `${"x\n".repeat(230)}`);
    writeFileSync(join(root, "tests/app.test.js"), "test('ok', () => {});\n");
    commitAll(root, "init");
    writeFileSync(join(root, "src/app.js"), "const a = 2;\n");
    commitAll(root, "change app");
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-survey-stats.mjs", "--root", root, "--json"],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`survey-stats failed: ${result.stderr || result.stdout}`);
    const stats = JSON.parse(result.stdout);
    if (!stats.totals?.files || !stats.totals?.lines) throw new Error("missing totals");
    if (!stats.tests?.files) throw new Error("missing test file count");
    if (!stats.largeFiles?.some((file) => file.path === "src/large.js")) throw new Error("missing large file signal");
    if (!stats.churn?.files?.some((file) => file.path === "src/app.js")) throw new Error("missing churn signal");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass survey-stats reports objective project signals");
});

runCheck("compass migrate-legacy copies legacy docs into v2 layout", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-migrate-legacy-"));
  try {
    mkdirSync(join(root, "docs/能力基线"), { recursive: true });
    mkdirSync(join(root, "docs/superpowers/plans/archive"), { recursive: true });
    writeFileSync(
      join(root, "docs/能力基线/支付模块.md"),
      "# 支付模块\n<!-- baseline-paths: src/payments -->\n<!-- verified-at: 2026-06-10 -->\n<!-- code-anchor: none -->\n",
    );
    writeFileSync(
      join(root, "docs/superpowers/plans/2026-06-10-支付模块-退款.md"),
      "# 支付模块 退款\n<!-- baseline-module: 支付模块 -->\n",
    );
    const result = spawnSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/compass-migrate-legacy.mjs", "--root", root],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`migrate-legacy failed: ${result.stderr || result.stdout}`);
    if (!existsSync(join(root, "docs/compass/baselines/支付模块.md"))) throw new Error("baseline was not migrated");
    if (!existsSync(join(root, "docs/compass/cuts/2026-06-10-支付模块-退款.md"))) {
      throw new Error("cut was not migrated");
    }
    if (!existsSync(join(root, "docs/compass/首页.md"))) throw new Error("v2 index was not created");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("compass migrate-legacy copies legacy docs into v2 layout");
});

runCheck("init-compass rejects retired project hook flag", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-retired-hook-"));
  try {
    const result = spawnSync(
      "node",
      [
        "plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs",
        "--root",
        root,
        "--with-hooks",
      ],
      { cwd: repoRoot, encoding: "utf8" },
    );
    if (result.status === 0) throw new Error("--with-hooks was accepted");
    if (!result.stderr.includes("Unknown argument: --with-hooks")) {
      throw new Error(`unexpected stderr: ${result.stderr.trim()}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("init-compass rejects retired project hook flag");
});

runCheck("init-compass smoke test creates no project hook", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-init-"));
  try {
    execFileSync(
      "node",
      ["plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs", "--root", root],
      {
        cwd: repoRoot,
        stdio: "pipe",
      },
    );
    for (const path of [
      "AGENTS.md",
      "docs/compass/首页.md",
      "docs/compass/baselines/_模板.md",
    ]) {
      if (!existsSync(join(root, path))) throw new Error(`missing initialized file: ${path}`);
    }
    const agents = readFileSync(join(root, "AGENTS.md"), "utf8");
    if (!agents.includes("<!-- compass-agent-workflow:start -->")) {
      throw new Error("AGENTS.md should include compass-agent-workflow block");
    }
    for (const phrase of ["罗盘自动调用流程", "罗盘接入", "罗盘开工", "罗盘收工", "对话分析", "任务分级", "先读基线", "先写切片", "sync 状态", "commit 状态", "后续动作", "优先最小相关验证"]) {
      if (!agents.includes(phrase)) throw new Error(`agent workflow block missing phrase: ${phrase}`);
    }
    for (const phrase of ["## 项目规则", "### 项目概览", "### 常用命令", "### 验证策略", "### 外部服务与密钥", "### 模块与基线映射", "### 业务术语", "### 禁止事项", "### 提交与工作区"]) {
      if (!agents.includes(phrase)) throw new Error(`AGENTS.md missing project rules skeleton phrase: ${phrase}`);
    }
    if (agents.includes("是否需要 sync：是/否")) {
      throw new Error("AGENTS.md should not include ambiguous old sync report format");
    }
    if (existsSync(join(root, ".claude/hooks/baseline-guard.mjs"))) {
      throw new Error("project-level hook should not be created");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("init-compass smoke test creates no project hook");
});

runCheck("baseline guard smoke test exits open on non-compass repo", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-nocompass-"));
  try {
    initGitRepo(root);
    const result = runBaselineGuard(root);
    if (result.status !== 0) {
      throw new Error(`baseline guard exited ${result.status}: ${result.stderr}`);
    }
    pass("baseline guard smoke test exits open on non-compass repo");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

runCheck("baseline guard reports v2 drift", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-v2-hook-"));
  try {
    initGitRepo(root);
    mkdirSync(join(root, "docs/compass/baselines"), { recursive: true });
    mkdirSync(join(root, "src/foo"), { recursive: true });
    writeFileSync(join(root, "src/foo/a.txt"), "initial\n");
    writeFileSync(join(root, "src/foo/b.txt"), "initial\n");
    writeFileSync(
      join(root, "docs/compass/baselines/foo.md"),
      "# foo\n<!-- baseline-paths: src/foo -->\n<!-- verified-at: 2026-06-10 -->\n<!-- code-anchor: none -->\n",
    );
    commitAll(root, "init");
    writeFileSync(join(root, "src/foo/a.txt"), "changed\n");
    writeFileSync(join(root, "src/foo/b.txt"), "changed\n");
    const result = runBaselineGuard(root);
    if (result.status !== 2) throw new Error(`expected exit 2, got ${result.status}`);
    if (!result.stderr.includes("foo")) throw new Error("expected stale module in stderr");
    if (result.stderr.includes("请只用一两句话") || result.stderr.includes("不要擅自执行")) {
      throw new Error(`hook leaked internal instructions: ${result.stderr}`);
    }
    const repeat = runBaselineGuard(root);
    if (repeat.status !== 0) throw new Error(`expected duplicate reminder to be silent, got ${repeat.status}: ${repeat.stderr}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("baseline guard reports v2 drift");
});

runCheck("baseline guard stays quiet for low-risk routine edits", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-low-risk-hook-"));
  try {
    initGitRepo(root);
    mkdirSync(join(root, "docs/compass/baselines"), { recursive: true });
    mkdirSync(join(root, "src/foo"), { recursive: true });
    writeFileSync(join(root, "src/foo/foo.test.js"), "test('ok', () => {});\n");
    writeFileSync(
      join(root, "docs/compass/baselines/foo.md"),
      "# foo\n<!-- baseline-paths: src/foo -->\n<!-- verified-at: 2026-06-10 -->\n<!-- code-anchor: none -->\n",
    );
    commitAll(root, "init");
    writeFileSync(join(root, "src/foo/foo.test.js"), "test('ok', () => {});\ntest('still ok', () => {});\n");
    const result = runBaselineGuard(root);
    if (result.status !== 0) throw new Error(`expected low-risk edit to be silent, got ${result.status}: ${result.stderr}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("baseline guard stays quiet for low-risk routine edits");
});

runCheck("baseline guard strict mode always reports drift", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-strict-hook-"));
  try {
    initGitRepo(root);
    mkdirSync(join(root, "docs/compass/baselines"), { recursive: true });
    mkdirSync(join(root, "src/foo"), { recursive: true });
    writeFileSync(join(root, "src/foo/a.txt"), "initial\n");
    writeFileSync(
      join(root, "docs/compass/baselines/foo.md"),
      "# foo\n<!-- baseline-paths: src/foo -->\n<!-- verified-at: 2026-06-10 -->\n<!-- code-anchor: none -->\n",
    );
    commitAll(root, "init");
    writeFileSync(join(root, "src/foo/a.txt"), "changed\n");
    const first = runBaselineGuard(root, ["--strict"]);
    const second = runBaselineGuard(root, ["--strict"]);
    for (const result of [first, second]) {
      if (result.status !== 2) throw new Error(`expected strict exit 2, got ${result.status}`);
      if (!result.stderr.includes("提交/发版前")) throw new Error(`strict output should mention commit/release preflight: ${result.stderr}`);
      if (!result.stderr.includes("foo")) throw new Error("expected stale module in strict stderr");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("baseline guard strict mode always reports drift");
});

runCheck("baseline guard reports legacy drift", () => {
  const root = mkdtempSync(join(tmpdir(), "compass-check-legacy-hook-"));
  try {
    initGitRepo(root);
    mkdirSync(join(root, "docs/能力基线"), { recursive: true });
    mkdirSync(join(root, "src/foo"), { recursive: true });
    writeFileSync(join(root, "src/foo/a.txt"), "initial\n");
    writeFileSync(join(root, "src/foo/b.txt"), "initial\n");
    writeFileSync(
      join(root, "docs/能力基线/foo.md"),
      "# foo\n<!-- baseline-paths: src/foo -->\n<!-- verified-at: 2026-06-10 -->\n<!-- code-anchor: none -->\n",
    );
    commitAll(root, "init");
    writeFileSync(join(root, "src/foo/a.txt"), "changed\n");
    writeFileSync(join(root, "src/foo/b.txt"), "changed\n");
    const result = runBaselineGuard(root);
    if (result.status !== 2) throw new Error(`expected exit 2, got ${result.status}`);
    if (!result.stderr.includes("foo")) throw new Error("expected stale module in stderr");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  pass("baseline guard reports legacy drift");
});

const failed = checks.filter((check) => !check.ok);
if (failed.length) {
  console.error(`\n${failed.length} check(s) failed.`);
  process.exit(1);
}

console.log(`\n${checks.length} checks passed.`);
