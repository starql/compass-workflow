#!/usr/bin/env node
// Collect objective signals for Compass survey: size, tests, churn, and large files.
import { execSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const args = process.argv.slice(2);

function readArg(name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  return args[index + 1] || null;
}

function hasFlag(name) {
  return args.includes(name);
}

if (hasFlag("--help") || hasFlag("-h")) {
  console.error(`Usage: node compass-survey-stats.mjs [--root <path>] [--since <git-date>] [--large-lines <n>] [--json]`);
  process.exit(0);
}

const root = resolve(readArg("--root") || process.cwd());
const since = readArg("--since") || "90 days ago";
const largeLines = Number(readArg("--large-lines") || 200);
const json = hasFlag("--json");

const ignoredDirs = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
  ".cache",
  "vendor",
]);

function isTextFile(path) {
  try {
    const sample = readFileSync(path);
    return !sample.subarray(0, 8000).includes(0);
  } catch {
    return false;
  }
}

function walk(dir, output = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && ignoredDirs.has(entry.name)) continue;
    const absolute = join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(absolute, output);
    } else if (entry.isFile()) {
      output.push(absolute);
    }
  }
  return output;
}

function lineCount(path) {
  if (!isTextFile(path)) return null;
  const content = readFileSync(path, "utf8");
  if (!content) return 0;
  return content.split(/\r?\n/).length - (content.endsWith("\n") ? 1 : 0);
}

function top(items, n = 20) {
  return items.slice().sort((a, b) => b.count - a.count || a.path.localeCompare(b.path)).slice(0, n);
}

function shell(command) {
  return execSync(command, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

const files = walk(root)
  .map((absolute) => {
    const rel = relative(root, absolute);
    return { absolute, path: rel, lines: lineCount(absolute) };
  })
  .filter((file) => file.lines !== null);

const byTopDir = new Map();
for (const file of files) {
  const dir = file.path.includes("/") ? file.path.split("/")[0] : ".";
  const item = byTopDir.get(dir) || { path: dir, count: 0, lines: 0 };
  item.count += 1;
  item.lines += file.lines;
  byTopDir.set(dir, item);
}

const testFiles = files.filter((file) => /(^|\/)(__tests__|tests?|specs?)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$/.test(file.path));

let churnFiles = [];
try {
  const out = shell(`git -c core.quotepath=false log --since=${JSON.stringify(since)} --name-only --pretty=format:`);
  const counts = new Map();
  for (const line of out.split("\n").map((item) => item.trim()).filter(Boolean)) {
    counts.set(line, (counts.get(line) || 0) + 1);
  }
  churnFiles = top([...counts.entries()].map(([path, count]) => ({ path, count })));
} catch {
  churnFiles = [];
}

let commitCount = 0;
try {
  const out = shell(`git log --since=${JSON.stringify(since)} --oneline`);
  commitCount = out ? out.split("\n").length : 0;
} catch {
  commitCount = 0;
}

const result = {
  root,
  since,
  totals: {
    files: files.length,
    lines: files.reduce((sum, file) => sum + file.lines, 0),
  },
  directories: top([...byTopDir.values()]),
  tests: {
    files: testFiles.length,
    lines: testFiles.reduce((sum, file) => sum + file.lines, 0),
    sample: testFiles.slice(0, 20).map((file) => file.path),
  },
  largeFiles: files
    .filter((file) => file.lines >= largeLines)
    .sort((a, b) => b.lines - a.lines)
    .slice(0, 20)
    .map(({ path, lines }) => ({ path, lines })),
  churn: {
    since,
    commits: commitCount,
    files: churnFiles,
  },
};

if (json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`# Compass Survey Stats`);
  console.log(``);
  console.log(`Root: ${root}`);
  console.log(`Since: ${since}`);
  console.log(`Files: ${result.totals.files}`);
  console.log(`Lines: ${result.totals.lines}`);
  console.log(`Test files: ${result.tests.files}`);
  console.log(`Commits: ${result.churn.commits}`);
  console.log(``);
  console.log(`## Largest Files`);
  for (const file of result.largeFiles) console.log(`- ${file.path}: ${file.lines} lines`);
  console.log(``);
  console.log(`## Churn Top Files`);
  for (const file of result.churn.files) console.log(`- ${file.path}: ${file.count} touches`);
}
