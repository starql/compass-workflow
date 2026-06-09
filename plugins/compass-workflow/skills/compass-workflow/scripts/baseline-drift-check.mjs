#!/usr/bin/env node
// Compass global baseline drift check.
// Run from a repository root that uses Compass baselines.
import { readFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";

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

function readMeta(content, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = content.match(new RegExp(`${escaped}:\\s*([^\\n>]+?)(?:\\s*-->)?$`, "m"));
  return m?.[1]?.trim();
}

function parseBaseline(file) {
  const content = readFileSync(join(baselineDir, file), "utf8");
  const pathsRaw = readMeta(content, "baseline-paths");
  const paths = pathsRaw
    ? pathsRaw.split(",").map((s) => s.trim()).filter((s) => s && !s.startsWith("<"))
    : [];
  const vm = content.match(
    /(?:最后核对|Last verified)[:：]\s*([0-9]{4}-[0-9]{2}-[0-9]{2})(?:[^@\n]*@\s*(?:commit\s*)?`?([0-9a-f]{7,40})`?)?/,
  );
  const metaHash = readMeta(content, "code-anchor");
  return {
    file,
    module: file.replace(/\.md$/, ""),
    paths,
    date: readMeta(content, "verified-at") || vm?.[1],
    hash: metaHash && metaHash !== "none" && !metaHash.startsWith("<") ? metaHash : vm?.[2],
  };
}

function shell(cmd) {
  return execSync(cmd, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

function quotePath(path) {
  return `'${path.replace(/'/g, "'\\''")}'`;
}

let files = [];
try {
  files = readdirSync(baselineDir).filter((f) => f.endsWith(".md") && !f.startsWith("_"));
} catch {
  console.error("Cannot list Compass baselines.");
  process.exit(1);
}

let changed = [];
try {
  changed = shell("git -c core.quotepath=false status --porcelain -uall")
    .split("\n")
    .map((l) => l.slice(3).trim())
    .filter(Boolean)
    .flatMap((p) => (p.includes(" -> ") ? p.split(" -> ") : [p]));
} catch {
  // ignore
}

const rows = [];
for (const file of files) {
  let baseline;
  try {
    baseline = parseBaseline(file);
  } catch (e) {
    rows.push({ file, status: "read-error", detail: e.message });
    continue;
  }

  if (!baseline.paths.length) {
    rows.push({ ...baseline, status: "no-paths", commits: [], uncommitted: [] });
    continue;
  }

  const quoted = baseline.paths.map(quotePath).join(" ");
  let logCmd = null;
  if (baseline.hash) logCmd = `git -c core.quotepath=false log ${baseline.hash}..HEAD --oneline -- ${quoted}`;
  else if (baseline.date) logCmd = `git -c core.quotepath=false log --since=${baseline.date} --oneline -- ${quoted}`;

  let commits = [];
  let logError = null;
  if (logCmd) {
    try {
      const drift = shell(logCmd);
      commits = drift ? drift.split("\n") : [];
    } catch (e) {
      logError = e.message;
    }
  }

  const uncommitted = changed.filter((f) => baseline.paths.some((p) => f.startsWith(p)));
  rows.push({ ...baseline, commits, uncommitted, logError });
}

const stale = rows.filter((r) => r.commits?.length || r.uncommitted?.length || r.logError || r.status === "no-paths");

console.log(`Compass drift check: ${rows.length} modules`);
if (!stale.length) {
  console.log("-> All baselines are fresh in committed-code and worktree dimensions.");
  process.exit(0);
}

for (const row of stale) {
  console.log(`\n${row.module || row.file}`);
  if (row.status === "no-paths") {
    console.log("  Warning: missing baseline-paths.");
    continue;
  }
  const anchor = row.hash ? `${row.date ?? "unknown"} @ ${row.hash}` : `${row.date ?? "unknown"} (no commit anchor)`;
  console.log(`  Anchor: ${anchor}`);
  if (row.logError) console.log(`  Warning: git log failed: ${row.logError}`);
  if (row.commits?.length) {
    console.log(`  Commits since anchor: ${row.commits.length}`);
    row.commits.slice(0, 5).forEach((c) => console.log(`    - ${c}`));
    if (row.commits.length > 5) console.log(`    ... ${row.commits.length - 5} more`);
  }
  if (row.uncommitted?.length) {
    console.log(`  Uncommitted changes: ${row.uncommitted.length}`);
    row.uncommitted.slice(0, 5).forEach((f) => console.log(`    - ${f}`));
    if (row.uncommitted.length > 5) console.log(`    ... ${row.uncommitted.length - 5} more`);
  }
}

console.log("\n-> Run audit for drifted modules before trusting their baselines.");
