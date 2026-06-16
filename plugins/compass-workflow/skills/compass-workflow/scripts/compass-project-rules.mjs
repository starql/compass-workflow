#!/usr/bin/env node
// Fill AGENTS.md project facts from local, non-secret repository evidence.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const args = process.argv.slice(2);

function usage() {
  console.error(`Usage: node compass-project-rules.mjs [--root <path>] [--dry-run]

Scans local project files and writes an automatic candidate block inside
AGENTS.md -> ## 项目规则. It preserves existing project rules and labels facts as
[已验证], [推断], or [待确认]. It never prints or reads secret values.`);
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
const dryRun = hasFlag("--dry-run");
const agentsPath = join(root, "AGENTS.md");

if (!existsSync(agentsPath)) {
  console.error("AGENTS.md not found. Run init-compass.mjs first.");
  process.exit(1);
}

function readText(relativePath) {
  const absolute = join(root, relativePath);
  return existsSync(absolute) ? readFileSync(absolute, "utf8") : "";
}

function readJson(relativePath) {
  try {
    return JSON.parse(readText(relativePath));
  } catch {
    return null;
  }
}

function packageManager() {
  if (existsSync(join(root, "pnpm-lock.yaml"))) return "pnpm";
  if (existsSync(join(root, "yarn.lock"))) return "yarn";
  if (existsSync(join(root, "package-lock.json"))) return "npm";
  return "npm";
}

function commandFor(pm, scriptName) {
  if (pm === "yarn") return `yarn ${scriptName}`;
  if (pm === "npm") return `npm run ${scriptName}`;
  return `pnpm ${scriptName}`;
}

function inferCommands(pkg) {
  const pm = packageManager();
  const scripts = pkg?.scripts || {};
  const lines = [];
  const known = [
    ["install", pm === "yarn" ? "yarn install" : `${pm} install`],
    ["dev", scripts.dev ? commandFor(pm, "dev") : null],
    ["test", scripts.test ? commandFor(pm, "test") : null],
    ["build", scripts.build ? commandFor(pm, "build") : null],
  ];
  for (const [label, command] of known) {
    if (command) lines.push(`- [已验证] \`${command}\`：来自 package.json / lockfile（${label}）。`);
  }
  for (const scriptName of Object.keys(scripts).filter((name) => /^(deploy|release|publish|preview)(:|$)/.test(name))) {
    lines.push(`- [已验证] \`${commandFor(pm, scriptName)}\`：来自 package.json scripts.${scriptName}。`);
  }
  if (!lines.some((line) => line.includes("test"))) {
    lines.push("- [待确认] 全量测试命令。");
  }
  return lines;
}

function inferValidation(pkg) {
  const scriptsText = JSON.stringify(pkg?.scripts || {});
  const depsText = JSON.stringify({ ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) });
  const pm = packageManager();
  const lines = [];
  if (/vitest/.test(scriptsText) || /vitest/.test(depsText)) {
    lines.push(`- [推断] focused 测试可用：\`${pm === "yarn" ? "yarn vitest run <file>" : `${pm} vitest run <file>`}\`，具体文件按改动范围选择。`);
  }
  if (pkg?.scripts?.test) {
    lines.push(`- [已验证] 全量测试：\`${commandFor(pm, "test")}\`。`);
  }
  if (pkg?.scripts?.build) {
    lines.push(`- [已验证] 构建：\`${commandFor(pm, "build")}\`。`);
  }
  lines.push("- [待确认] 哪些纯文档/基线改动可复用最近验证结果。");
  return lines;
}

function readBaselineMappings() {
  const baselineDir = existsSync(join(root, "docs/compass/baselines"))
    ? "docs/compass/baselines"
    : existsSync(join(root, "docs/能力基线"))
      ? "docs/能力基线"
      : null;
  if (!baselineDir) return ["- [待确认] 模块与 baseline 映射。"];
  const absoluteDir = join(root, baselineDir);
  const mappings = [];
  for (const file of readdirSync(absoluteDir).filter((name) => name.endsWith(".md") && !name.startsWith("_"))) {
    const relative = `${baselineDir}/${file}`;
    const content = readText(relative);
    const pathsMatch = content.match(/<!--\s*baseline-paths:\s*([^>]+?)\s*-->/);
    const moduleName = basename(file, ".md");
    const paths = pathsMatch?.[1]?.trim();
    mappings.push(`- [已验证] \`${moduleName}\`：\`${relative}\`${paths ? `，源码路径 ${paths}` : ""}。`);
  }
  return mappings.length ? mappings : ["- [待确认] 模块与 baseline 映射。"];
}

function inferExternalServices(readme, pkg) {
  const text = `${readme}\n${JSON.stringify(pkg || {})}`;
  const services = [];
  if (/\bCOS\b|腾讯云|cos-node|deploy-cos/i.test(text)) services.push("COS");
  if (/\bOSS\b/i.test(text)) services.push("OSS");
  if (/\bS3\b/i.test(text)) services.push("S3");
  if (/支付|payment/i.test(text)) services.push("支付");
  if (/短信|sms/i.test(text)) services.push("短信");
  if (!services.length) return ["- [待确认] 外部服务、配置文件和非敏感形状校验。"];
  return [
    `- [推断] 涉及服务：${[...new Set(services)].join("、")}。`,
    "- [待确认] 配置文件路径、key/token 形状校验和实际连通验证命令。",
    "- [已验证] 禁止打印密钥原文；只描述前缀、长度、是否占位符等非敏感形状。",
  ];
}

function inferOverview(readme, pkg) {
  const name = pkg?.name || readme.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return [
    name ? `- [推断] 项目名称：${name}。` : "- [待确认] 项目用途。",
    pkg?.dependencies?.vue || pkg?.devDependencies?.vite ? "- [推断] 技术栈包含 Vue/Vite 前端工具链。" : "- [待确认] 主要技术栈。",
    "- [待确认] 主要入口和核心业务流。",
  ];
}

function renderAutoBlock() {
  const pkg = readJson("package.json");
  const readme = readText("README.md");
  return `<!-- compass-project-rules:auto:start -->
### 自动候选项目事实

> 由 \`compass-project-rules.mjs\` 根据本地文件生成。请把 [推断] / [待确认] 项改成项目真实规则；本区块可重复生成，人工规则请写在本区块外。

#### 项目概览
${inferOverview(readme, pkg).join("\n")}

#### 常用命令
${inferCommands(pkg).join("\n")}

#### 验证策略
${inferValidation(pkg).join("\n")}

#### 外部服务与密钥
${inferExternalServices(readme, pkg).join("\n")}

#### 模块与基线映射
${readBaselineMappings().join("\n")}

#### 业务术语
- [待确认] 本项目特有业务术语和同义词。

#### 禁止事项
- [待确认] 不应修改、生成或提交的文件。

#### 提交与工作区
- [待确认] 多主题改动是否拆分提交、哪些生成物不应提交。
<!-- compass-project-rules:auto:end -->`;
}

function ensureProjectRules(content) {
  if (content.includes("\n## 项目规则") || content.startsWith("## 项目规则")) return content;
  return `${content.replace(/\s*$/, "")}\n\n## 项目规则\n\n> 本区块记录项目事实；罗盘升级不会覆盖。\n`;
}

function upsertAutoBlock(content, block) {
  const start = "<!-- compass-project-rules:auto:start -->";
  const end = "<!-- compass-project-rules:auto:end -->";
  if (content.includes(start) && content.includes(end)) {
    return content.replace(new RegExp(`${start}[\\s\\S]*?${end}`), block);
  }
  const headingMatch = content.match(/(^|\n)## 项目规则\s*\n/);
  if (!headingMatch) return `${content.replace(/\s*$/, "")}\n\n${block}\n`;
  const insertAt = headingMatch.index + headingMatch[0].length;
  return `${content.slice(0, insertAt)}\n${block}\n${content.slice(insertAt)}`;
}

const current = readText("AGENTS.md");
const next = upsertAutoBlock(ensureProjectRules(current), renderAutoBlock());

if (dryRun) {
  console.log(next);
} else if (next !== current) {
  writeFileSync(agentsPath, next);
  console.log("Updated AGENTS.md project rules candidate block.");
} else {
  console.log("AGENTS.md project rules candidate block already up to date.");
}
