#!/usr/bin/env node
// Create a Compass baseline draft with required machine-readable metadata.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);

function usage() {
  console.error(`Usage: node compass-new-baseline.mjs [--root <path>] --module <name> --paths <path[,path]> [--id <id>] [--date YYYY-MM-DD] [--anchor <hash|none>] [--force]

Creates docs/compass/baselines/<module>.md with baseline-id, baseline-paths, verified-at, and code-anchor.
Uses legacy docs/能力基线/ when docs/能力基线 exists and docs/compass does not.`);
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
const pathsRaw = readArg("--paths") || readArg("-p");
const date = readArg("--date") || new Date().toISOString().slice(0, 10);
const force = hasFlag("--force");

if (!moduleName || !pathsRaw) {
  usage();
  process.exit(1);
}

if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.error(`Invalid --date: ${date}`);
  process.exit(1);
}

function slug(value) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\\/:*?"<>|#%{}^~[\]`]+/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    || "module";
}

function currentCommit() {
  const explicit = readArg("--anchor");
  if (explicit) return explicit;
  try {
    return execSync("git rev-parse --short HEAD", { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "none";
  }
}

const paths = pathsRaw.split(",").map((item) => item.trim()).filter(Boolean);
if (!paths.length) {
  console.error("--paths must contain at least one source path.");
  process.exit(1);
}

const hasV2 = existsSync(join(root, "docs/compass"));
const hasLegacy = existsSync(join(root, "docs/能力基线"));
const baselineDir = hasV2 || !hasLegacy ? "docs/compass/baselines" : "docs/能力基线";
const baselineId = readArg("--id") || slug(moduleName);
const fileName = `${slug(moduleName)}.md`;
const relativePath = join(baselineDir, fileName);
const absolutePath = join(root, relativePath);

if (existsSync(absolutePath) && !force) {
  console.error(`Baseline already exists: ${relativePath}`);
  console.error("Re-run with --force to overwrite.");
  process.exit(1);
}

mkdirSync(join(root, baselineDir), { recursive: true });

const anchor = currentCommit();
const content = `# ${moduleName} 能力基线

<!-- baseline-id: ${baselineId} -->
<!-- baseline-paths: ${paths.join(", ")} -->
<!-- verified-at: ${date} -->
<!-- code-anchor: ${anchor} -->

> 这份文档记录「${moduleName}」当前实现事实，不记录计划、愿望或本轮进度。
> 只有当本模块的能力、行为契约、数据模型、依赖边界或关键维护判断改变基线断言时，才需要同步更新本文件。
> 小 bug、小样式、文案或测试补充可延迟同步或跳过。
>
> 最后核对：${date} @ commit ${anchor}

---

## 模块定位

- 

## 一、对外能力

- 

## 二、技术节点

| 节点 | 路径 | 当前职责 | 改动风险 |
|---|---|---|---|
|  |  |  |  |

只放稳定关键节点，不放完整文件树。

## 三、行为契约

**正常路径：**
- 当 … → 应 …

**失败 / 边界：**
- 当 … → 应 …

**明确未保证：**
- 

## 四、当前实现状态与差距

1. 

## 五、数据模型与持久化

- 

## 六、依赖与边界

- 

## 七、关键历史决策

1. 

只放仍影响当前维护判断的决策。

## 八、技术债 / 脆弱点清单

1. 

## 不写入本基线

- 本轮完成了什么。
- 下一步计划。
- cut 任务列表。
- 临时 QA 截图和人工待判断。
- 已解决且不再影响维护的历史问题。
- 大段源码索引或完整文件树。
`;

writeFileSync(absolutePath, content);
console.log(`Created ${relativePath}`);
