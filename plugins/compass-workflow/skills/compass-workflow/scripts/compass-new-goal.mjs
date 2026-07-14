#!/usr/bin/env node
// Create a Compass goal draft with required machine-readable metadata.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);

function usage() {
  console.error(`Usage: node compass-new-goal.mjs [--root <path>] --module <name> --goal <goal-name> --baseline <baseline-id> [--date YYYY-MM-DD] [--force]

Creates docs/compass/goals/<goal-slug>.md with goal-id, based-on-baseline, and status metadata.
Only supports v2 layout (docs/compass). Legacy layout is not supported for goals.`);
}

function readArg(name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  return args[index + 1] || null;
}

function hasFlag(name) {
  return args.includes(name);
}

if (hasFlag("--help") || hasFlag("-h")) {
  usage();
  process.exit(0);
}

const root = resolve(readArg("--root") || process.cwd());
const moduleName = readArg("--module") || readArg("-m");
const goalName = readArg("--goal") || readArg("-g");
const baselineId = readArg("--baseline") || readArg("-b");
const date = readArg("--date") || new Date().toISOString().slice(0, 10);
const force = hasFlag("--force");

if (!moduleName || !goalName || !baselineId) {
  usage();
  process.exit(1);
}

if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error(`Invalid --date: ${date}`);
  process.exit(1);
}

const hasV2 = existsSync(join(root, "docs/compass"));
if (!hasV2) {
  console.error("Goals require v2 layout (docs/compass/). Legacy layout is not supported.");
  process.exit(1);
}

const goalsDir = "docs/compass/goals";

function slug(value) {
  return value
    .trim()
    .replace(/[\\/:*?"<>|#%{}^~[\]`]+/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    || "未命名";
}

const goalId = slug(goalName);
const fileName = `${goalId}.md`;
const relativePath = join(goalsDir, fileName);
const absolutePath = join(root, relativePath);

if (existsSync(absolutePath) && !force) {
  console.error(`Goal already exists: ${relativePath}`);
  console.error("Re-run with --force to overwrite.");
  process.exit(1);
}

mkdirSync(join(root, goalsDir), { recursive: true });

const content = `# 规划目标：${goalName}

<!-- goal-id: ${goalId} -->
<!-- based-on-baseline: ${baselineId} -->
<!-- module: ${moduleName} -->
<!-- created: ${date} -->
<!-- status: active -->

> 规划目标 ≠ 切片目标（\`## 目标（一句话）\`）。规划目标是跨切片的长期追踪链，记录基线差距 → 切片序列 → 完成标准；切片目标是单次变更的局部产出描述。

## 基线差距分析

当前基线（baseline-id: ${baselineId}，模块：${moduleName}）记录：
目标状态：

## 切片执行记录

| # | 切片 | 状态 | 完成后基线变化 |
|---|---|---|---|
| 1 | - | ⏳ 待开始 | - |

## 验收标准

**正常路径：**
- 当 ... → 应 ...

**边界：**
- 当 ... → 应 ...

## 不在此目标范围

- ... —— 独立目标

## 完成宣告

当上述切片全部完成且验收标准全部满足时，此目标完成。将本文件移至 \`goals/archive/\`。
`;

writeFileSync(absolutePath, content);
console.log(`Created ${relativePath}`);
