#!/usr/bin/env node
// Compass baseline freshness check for one module.
// Usage: node baseline-freshness.mjs <module name or baseline filename>
import { readFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";

const arg = process.argv[2];
if (!arg) {
  console.error("Usage: node baseline-freshness.mjs <module/baseline filename>");
  process.exit(1);
}

const cwd = process.cwd();
const baselineDirCandidates = [
  join(cwd, "docs/compass/baselines"),
  join(cwd, "docs/能力基线"),
];
const baselineDir = baselineDirCandidates.find((dir) => {
  try {
    return readdirSync(dir).some((f) => f.endsWith(".md"));
  } catch {
    return false;
  }
});

if (!baselineDir) {
  console.error("Cannot find Compass baselines. Expected docs/compass/baselines or docs/能力基线.");
  process.exit(1);
}

let file = arg.endsWith(".md") ? arg : `${arg}.md`;
let content;
try {
  content = readFileSync(join(baselineDir, file), "utf8");
} catch {
  let files = [];
  try {
    files = readdirSync(baselineDir).filter((f) => f.endsWith(".md") && !f.startsWith("_"));
  } catch {
    console.error("Cannot list Compass baselines.");
    process.exit(1);
  }
  const match = files.find((f) => f.includes(arg));
  if (!match) {
    console.error(`Cannot find baseline: ${arg} (existing: ${files.join(", ") || "none"})`);
    process.exit(1);
  }
  file = match;
  content = readFileSync(join(baselineDir, file), "utf8");
}

function readMeta(name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = content.match(new RegExp(`${escaped}:\\s*([^\\n>]+?)(?:\\s*-->)?$`, "m"));
  return m?.[1]?.trim();
}

const pathsRaw = readMeta("baseline-paths");
const paths = pathsRaw
  ? pathsRaw.split(",").map((s) => s.trim()).filter((s) => s && !s.startsWith("<"))
  : [];

const vm = content.match(
  /(?:最后核对|Last verified)[:：]\s*([0-9]{4}-[0-9]{2}-[0-9]{2})(?:[^@\n]*@\s*(?:commit\s*)?`?([0-9a-f]{7,40})`?)?/,
);
const date = readMeta("verified-at") || vm?.[1];
const metaHash = readMeta("code-anchor");
const hash = metaHash && metaHash !== "none" && !metaHash.startsWith("<") ? metaHash : vm?.[2];

console.log(`Baseline: ${file}`);
console.log(`Paths: ${paths.length ? paths.join(", ") : "(missing baseline-paths)"}`);
console.log(`Anchor: ${date ?? "unknown"}${hash ? ` @ ${hash}` : " (no commit anchor)"}`);

if (!paths.length) {
  console.log("Warning: missing baseline-paths; cannot calculate drift.");
  process.exit(0);
}

function quotePath(path) {
  return `'${path.replace(/'/g, "'\\''")}'`;
}

const quoted = paths.map(quotePath).join(" ");
let logCmd = null;
if (hash) logCmd = `git -c core.quotepath=false log ${hash}..HEAD --oneline -- ${quoted}`;
else if (date) logCmd = `git -c core.quotepath=false log --since=${date} --oneline -- ${quoted}`;

if (logCmd) {
  let drift = "";
  try {
    drift = execSync(logCmd, { cwd, encoding: "utf8" }).trim();
  } catch (e) {
    console.log(`Warning: git log failed: ${e.message}`);
    process.exit(0);
  }
  const commits = drift ? drift.split("\n") : [];
  console.log(`\nCommits touching baseline paths since anchor: ${commits.length}`);
  commits.forEach((c) => console.log(`  - ${c}`));
  if (commits.length) console.log("\n-> Baseline may be stale. Run audit before trusting it.");
  else console.log("\n-> Baseline is fresh in committed-code dimension.");
} else {
  console.log("\nWarning: no date/hash anchor; cannot calculate committed-code drift.");
}

let changed = [];
try {
  changed = execSync("git -c core.quotepath=false status --porcelain -uall", { cwd, encoding: "utf8" })
    .split("\n")
    .map((l) => l.slice(3).trim())
    .filter(Boolean);
} catch {
  // ignore non-git repositories
}
const uncommitted = changed.filter((f) => paths.some((p) => f.startsWith(p)));
if (uncommitted.length) {
  console.log(`\nUncommitted module changes: ${uncommitted.length}`);
  uncommitted.forEach((f) => console.log(`  - ${f}`));
} else {
  console.log("\nUncommitted module changes: none");
}
