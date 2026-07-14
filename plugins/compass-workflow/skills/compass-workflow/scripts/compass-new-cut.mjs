#!/usr/bin/env node
// Create a Compass slice plan draft with required metadata.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);

function usage() {
  console.error(`Usage: node compass-new-cut.mjs [--root <path>] --module <name> --topic <topic> [--goal <goal-id>] [--date YYYY-MM-DD] [--force]

Creates docs/compass/cuts/<date>-<module>-<topic>.md with a baseline-module marker.
Optional --goal adds a goal-id marker for linking the cut to a planning goal.
Uses legacy docs/superpowers/plans/ when docs/能力基线 exists and docs/compass does not.`);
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
const topic = readArg("--topic") || readArg("-t") || "未命名切片";
const goalId = readArg("--goal") || readArg("-g") || "";
const date = readArg("--date") || new Date().toISOString().slice(0, 10);
const force = hasFlag("--force");

if (!moduleName) {
  usage();
  process.exit(1);
}

if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error(`Invalid --date: ${date}`);
  process.exit(1);
}

const hasV2 = existsSync(join(root, "docs/compass"));
const hasLegacy = existsSync(join(root, "docs/能力基线"));
const cutDir = hasV2 || !hasLegacy ? "docs/compass/cuts" : "docs/superpowers/plans";

function slug(value) {
  return value
    .trim()
    .replace(/[\\/:*?"<>|#%{}^~[\]`]+/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    || "未命名";
}

const fileName = `${date}-${slug(moduleName)}-${slug(topic)}.md`;
const relativePath = join(cutDir, fileName);
const absolutePath = join(root, relativePath);

if (existsSync(absolutePath) && !force) {
  console.error(`Slice already exists: ${relativePath}`);
  console.error("Re-run with --force to overwrite.");
  process.exit(1);
}

mkdirSync(join(root, cutDir), { recursive: true });

const content = `# ${moduleName} - ${topic}

<!-- baseline-module: ${moduleName} -->${goalId ? `
<!-- goal-id: ${goalId} -->` : ""}
<!-- created-at: ${date} -->
<!-- status: active -->

> **核心问题**：

## 目标

-

## 范围

### 本切片做

- 

### 本切片不做

- 

## 基线引用

- 读取 \`docs/compass/baselines/${moduleName}.md\` 或项目对应基线文件后补充引用。

## 技术方案

- 

## 任务拆分

### 阶段 0 - 准备

- [ ] 

### 最终阶段 - 回写基线

- [ ] 更新能力基线
- [ ] 归档本切片
- [ ] 刷新罗盘首页

## 进度

- 当前进度：
- 下一步：

## 验收清单

- [ ] 正常路径：
- [ ] 边界情况：
- [ ] 失败路径：
- [ ] 不回归：

## 风险

- 
`;

writeFileSync(absolutePath, content);
console.log(`Created ${relativePath}`);
