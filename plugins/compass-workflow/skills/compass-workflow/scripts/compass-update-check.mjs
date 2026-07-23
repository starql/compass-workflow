#!/usr/bin/env node
// Failure-open Compass plugin update helper for explicit invocation.
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, fstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const args = process.argv.slice(2);
const DEFAULT_CACHE_TTL_HOURS = 24;
const PLUGIN_COMMAND_TIMEOUT_MS = 3000;

function usage() {
  console.log(`Usage: node compass-update-check.mjs [--force] [--dry-run] [--cache-ttl-hours HOURS]

half-automatic Compass plugin update checker. It may refresh installed Compass plugin bundles
through Codex or Claude plugin managers, but it does not run compass-upgrade.mjs and
project guidance stays manual.

Boundary: does not run compass-upgrade.mjs; project guidance stays manual.
`);
}

function hasFlag(name) {
  return args.includes(name);
}

function readArg(name, fallback) {
  const index = args.indexOf(name);
  if (index === -1) return fallback;
  return args[index + 1] || fallback;
}

function parseCacheTtlHours() {
  const raw = readArg("--cache-ttl-hours", String(DEFAULT_CACHE_TTL_HOURS));
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_CACHE_TTL_HOURS;
}

const force = hasFlag("--force");
const dryRun = hasFlag("--dry-run");
const ttlHours = parseCacheTtlHours();

function readHookInput() {
  if (process.stdin.isTTY) return {};
  return new Promise((resolve) => {
    let raw = "";
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        const text = raw.trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        resolve({});
      }
    };

    try {
      const stdin = fstatSync(0);
      if (!stdin.isFile() && !stdin.isFIFO()) {
        resolve({});
        return;
      }
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk) => {
        raw += chunk;
      });
      process.stdin.on("end", finish);
      process.stdin.on("error", () => resolve({}));
      setTimeout(finish, 500);
    } catch {
      resolve({});
    }
  });
}

function commandExists(command) {
  try {
    const paths = (process.env.PATH || "").split(delimiter).filter(Boolean);
    return paths.some((path) => {
      try {
        accessSync(join(path, command), constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function detectManagers() {
  return [
    {
      name: "codex",
      exists: commandExists("codex"),
      commands: [
        ["codex", ["plugin", "marketplace", "upgrade", "gylc"]],
        ["codex", ["plugin", "add", "compass-workflow@gylc"]],
      ],
    },
    {
      name: "claude",
      exists: commandExists("claude"),
      commands: [
        ["claude", ["plugin", "marketplace", "update", "gylc"]],
        ["claude", ["plugin", "update", "compass-workflow@gylc"]],
      ],
    },
  ].filter((manager) => manager.exists);
}

function cacheKeyFor(managers) {
  const names = managers.map((manager) => manager.name).sort().join("-") || "none";
  return `${names}.txt`;
}

function cachePathFor(managers) {
  return join(tmpdir(), "compass-update-check", cacheKeyFor(managers));
}

function shouldSkipByCache(cachePath) {
  if (force || dryRun || ttlHours <= 0) return false;
  if (!existsSync(cachePath)) return false;
  try {
    const checkedAt = Number(readFileSync(cachePath, "utf8"));
    return Date.now() - checkedAt < ttlHours * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

function writeCache(cachePath) {
  try {
    mkdirSync(join(tmpdir(), "compass-update-check"), { recursive: true });
    writeFileSync(cachePath, String(Date.now()));
  } catch {
    // Failure-open: cache writes must not block the user's workflow.
  }
}

function runCommand(command, commandArgs) {
  if (dryRun) {
    console.log(`dry-run: ${command} ${commandArgs.join(" ")}`);
    return true;
  }
  const result = spawnSync(command, commandArgs, {
    encoding: "utf8",
    stdio: "ignore",
    timeout: PLUGIN_COMMAND_TIMEOUT_MS,
  });
  return !result.error && result.status === 0;
}

try {
  if (hasFlag("--help") || hasFlag("-h")) {
    usage();
    process.exit(0);
  }

  const input = await readHookInput();
  if (input.stop_hook_active === true) process.exit(0);

  const cwd = input.cwd || process.cwd();
  const managers = detectManagers();
  const cachePath = cachePathFor(managers);

  if (shouldSkipByCache(cachePath)) process.exit(0);

  let updated = false;
  for (const manager of managers) {
    for (const [command, commandArgs] of manager.commands) {
      updated = runCommand(command, commandArgs) || updated;
    }
  }

  if (dryRun && managers.length === 0) {
    console.log("dry-run: no available plugin manager found; failure-open");
  }

  if (!dryRun && updated) {
    console.log(`Compass plugin update checked. Project rules are not auto-rewritten; project refresh remains manual. Run compass-upgrade.mjs --root ${shellQuote(cwd)}`);
  }

  if (!dryRun) writeCache(cachePath);
} catch (error) {
  if (dryRun) console.log(`dry-run: failure-open (${error?.message || "unknown error"})`);
}

process.exit(0);
