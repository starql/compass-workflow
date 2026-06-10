#!/usr/bin/env node
// Scan external plan directories for plans that may be related to the current project.
// Covers project-level and global plan directories for both Claude Code and Codex.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { homedir } from "node:os";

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
  console.error(`Usage: node compass-scan-plans.mjs [--root <path>] [--json]

Scans project-level and global plan directories for plans
that may be related to the current project.`);
  process.exit(0);
}

const root = resolve(readArg("--root") || process.cwd());
const json = hasFlag("--json");

// Collect project identity keywords for relevance matching.
function projectKeywords() {
  const keywords = [];
  const name = basename(root);
  if (name) keywords.push(name.toLowerCase());

  try {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    if (pkg.name) keywords.push(pkg.name.toLowerCase());
  } catch {
    // no package.json
  }

  return keywords;
}

// Read plan title from first # heading, fallback to filename.
function planTitle(content, filename) {
  const m = content.match(/^#\s+(.+)$/m);
  return m?.[1]?.trim() || filename;
}

// Score plan relevance based on keyword matches in title and body.
function relevanceScore(title, body, keywords) {
  if (!keywords.length) return 0;
  const haystack = `${title}\n${body.slice(0, 2000)}`.toLowerCase();
  let score = 0;
  for (const kw of keywords) {
    let pos = 0;
    while ((pos = haystack.indexOf(kw, pos)) !== -1) {
      score += 1;
      pos += kw.length;
    }
  }
  return score;
}

const planDirs = [
  // Project-level (may exist for plans scoped to this repo)
  join(root, ".claude", "plans"),
  join(root, ".codex", "plans"),
  // Global (user-level)
  join(homedir(), ".claude", "plans"),
  join(homedir(), ".codex", "plans"),
];

const keywords = projectKeywords();
const results = [];

for (const dir of planDirs) {
  if (!existsSync(dir)) continue;

  let files;
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".md"));
  } catch {
    continue;
  }

  for (const file of files) {
    const path = join(dir, file);
    let content;
    try {
      content = readFileSync(path, "utf8");
    } catch {
      continue;
    }

    const title = planTitle(content, file);
    const score = relevanceScore(title, content, keywords);

    const isProjectLevel = dir.startsWith(root);
    const sourceLabel = isProjectLevel
      ? relative(root, dir)
      : `~/${relative(homedir(), dir)}`;

    results.push({
      source: sourceLabel,
      file,
      path,
      title,
      score,
    });
  }
}

results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));

if (json) {
  console.log(JSON.stringify({ root, keywords, plans: results }, null, 2));
} else {
  if (!results.length) {
    console.log("No external plans found.");
    process.exit(0);
  }

  console.log(`# External Plans (${results.length} found)`);
  console.log();
  console.log(`Project: ${root}`);
  console.log(`Keywords: ${keywords.join(", ") || "(none)"}`);
  console.log();

  const relevant = results.filter((r) => r.score > 0);
  const others = results.filter((r) => r.score === 0);

  if (relevant.length) {
    console.log(`## Likely Related (${relevant.length})`);
    console.log();
    for (const plan of relevant) {
      console.log(`- [ ] **${plan.title}**`);
      console.log(`  Source: \`${plan.source}\` — ${plan.file}`);
      console.log(`  Score: ${plan.score}`);
      console.log();
    }
  }

  if (others.length) {
    console.log(`## Others (${others.length})`);
    console.log();
    for (const plan of others) {
      console.log(`- **${plan.title}** — \`${plan.source}/${plan.file}\``);
    }
    console.log();
  }

  if (relevant.length) {
    console.log("Use compass-import-plan.mjs to move a plan into docs/compass/cuts/.");
  }
}
