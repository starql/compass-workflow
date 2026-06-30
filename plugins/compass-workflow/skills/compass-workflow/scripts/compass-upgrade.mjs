#!/usr/bin/env node
// Upgrade a target repository's Compass project guidance to the bundled plugin rules.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);

function usage() {
  console.error(`Usage: node compass-upgrade.mjs [--root <path>] [--legacy-layout] [--skip-plugin-update]

Mutates project guidance: may update installed Compass plugins, refresh AGENTS.md
and Compass templates through init-compass --force, ensure CLAUDE.md references
@AGENTS.md, neutralize legacy v2 entry aliases, then run compass-doctor as
read-only verification.`);
}

function readArg(name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    console.error(`${name} requires a value`);
    process.exit(1);
  }
  args.splice(index, 2);
  return value;
}

function consumeFlag(name) {
  const index = args.indexOf(name);
  if (index === -1) return false;
  args.splice(index, 1);
  return true;
}

if (args.includes("--help") || args.includes("-h")) {
  usage();
  process.exit(0);
}

const root = resolve(readArg("--root") || process.cwd());
const legacyLayout = consumeFlag("--legacy-layout");
const skipPluginUpdate = consumeFlag("--skip-plugin-update");

if (args.length) {
  console.error(`Unknown argument: ${args[0]}`);
  usage();
  process.exit(1);
}

const actions = [];

if (!skipPluginUpdate) {
  updatePluginManagers(actions);
} else {
  actions.push("plugin update skipped");
}

const initArgs = [join(scriptDir, "init-compass.mjs"), "--root", root, "--force", "--claude-link"];
if (legacyLayout) initArgs.push("--legacy-layout");
execFileSync("node", initArgs, { stdio: "pipe" });
actions.push("project Compass templates refreshed");

const aliasActions = neutralizeLegacyV2Aliases(root, legacyLayout);
actions.push(...aliasActions);

const claudeStatus = ensureClaudeReferencesAgents(root);
actions.push(`CLAUDE.md ${claudeStatus}`);

const doctor = spawnSync("node", [join(scriptDir, "compass-doctor.mjs"), "--root", root], {
  encoding: "utf8",
});

console.log("Compass upgrade complete.");
console.log("Boundary: Mutates project guidance; uses doctor verification after writes.");
console.log("Post-upgrade: 建议新开会话；若旧会话仍显示旧版本、旧规则或旧缓存路径，请重启 Codex。");
console.log(`Root: ${root}`);
for (const action of actions) console.log(`- ${action}`);
if (doctor.stdout.trim()) {
  console.log("");
  console.log(doctor.stdout.trim());
}
if (doctor.stderr.trim()) console.error(doctor.stderr.trim());
process.exit(doctor.status || 0);

function updatePluginManagers(log) {
  const codex = commandExists("codex");
  const claude = commandExists("claude");
  if (codex) {
    runOptional("codex", ["plugin", "marketplace", "upgrade", "gylc"], log);
    runOptional("codex", ["plugin", "add", "compass-workflow@gylc"], log);
  } else {
    log.push("codex CLI not found; skipped Codex plugin update");
  }
  if (claude) {
    runOptional("claude", ["plugin", "marketplace", "update", "gylc"], log);
    runOptional("claude", ["plugin", "update", "compass-workflow@gylc"], log);
  } else {
    log.push("claude CLI not found; skipped Claude plugin update");
  }
}

function commandExists(command) {
  const result = spawnSync("sh", ["-lc", `command -v ${command}`], { encoding: "utf8" });
  return result.status === 0;
}

function runOptional(command, commandArgs, log) {
  const result = spawnSync(command, commandArgs, { encoding: "utf8" });
  const label = `${command} ${commandArgs.join(" ")}`;
  if (result.status === 0) {
    log.push(`${label}: ok`);
  } else {
    log.push(`${label}: skipped/failed`);
  }
}

function ensureClaudeReferencesAgents(projectRoot) {
  const path = join(projectRoot, "CLAUDE.md");
  if (!existsSync(path)) {
    writeFileSync(path, "# CLAUDE.md\n\n@AGENTS.md\n");
    return "created with @AGENTS.md";
  }
  const current = readFileSync(path, "utf8");
  if (current.includes("@AGENTS.md")) return "already references @AGENTS.md";
  writeFileSync(path, `${current.replace(/\s*$/, "")}\n\n@AGENTS.md\n`);
  return "updated with @AGENTS.md";
}

function neutralizeLegacyV2Aliases(projectRoot, isLegacyLayout) {
  if (isLegacyLayout) return [];
  const aliases = [
    {
      path: "docs/compass/workflow.md",
      canonical: "docs/compass/工作流.md",
      title: "罗盘工作流",
    },
    {
      path: "docs/compass/baselines/_template.md",
      canonical: "docs/compass/baselines/_模板.md",
      title: "基线模板",
    },
    {
      path: "docs/compass/cuts/_template.md",
      canonical: "docs/compass/cuts/_模板.md",
      title: "切片模板",
    },
    {
      path: "docs/compass/index.md",
      canonical: "docs/compass/首页.md",
      title: "罗盘首页",
    },
  ];
  const updated = [];
  for (const alias of aliases) {
    const target = join(projectRoot, alias.path);
    if (!existsSync(target)) continue;
    writeFileSync(
      target,
      `# 兼容入口：${alias.title}\n\n此文件是旧路径兼容入口。当前规则以 \`${alias.canonical}\` 为准；请不要在这里维护第二份规则。\n\n同步边界：只有改变基线断言或完成切片时才需要用自然语言触发“罗盘同步 <模块> 基线”；小 bug、小样式、文案、日志、测试补充、局部防御性修复或纯机械改名可跳过或延迟同步。\n`,
    );
    updated.push(`legacy alias neutralized: ${alias.path}`);
  }
  return updated;
}
