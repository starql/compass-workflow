#!/usr/bin/env node
// Check whether Compass baselines are concrete enough to audit.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const requiredSections = [
  "模块定位",
  "对外能力",
  "技术节点",
  "行为契约",
  "当前实现状态",
  "数据模型",
  "依赖与边界",
  "历史",
  "技术债",
  "不写入本基线",
];

const newStructureSections = new Set(["技术节点", "依赖与边界", "不写入本基线"]);

function usage() {
  console.error(`Usage: node compass-baseline-lint.mjs [--root <path>] [--json]

Checks baseline metadata, placeholder residue, core sections, behavior-contract shape, measurable assertions, and baseline-paths existence.`);
}

function readMeta(content, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = content.match(new RegExp(`${escaped}:\\s*([^\\n>]+?)(?:\\s*-->)?$`, "m"));
  return match?.[1]?.trim();
}

function detectLayout(root) {
  const v2 = join(root, "docs/compass/baselines");
  const legacy = join(root, "docs/能力基线");
  if (existsSync(v2)) return { name: "v2", baselineDir: "docs/compass/baselines" };
  if (existsSync(legacy)) return { name: "legacy", baselineDir: "docs/能力基线" };
  return null;
}

function listBaselines(root, baselineDir) {
  try {
    return readdirSync(join(root, baselineDir))
      .filter((name) => name.endsWith(".md") && !name.startsWith("_"))
      .sort();
  } catch {
    return [];
  }
}

function hasPlaceholder(content) {
  const withoutComments = content.replace(/<!--[\s\S]*?-->/g, "");
  return [
    /<[^>\n]+>/,
    /(^|\s)[.。]*…/,
    /^-\s*$/m,
    /^\d+\.\s*$/m,
  ].some((pattern) => pattern.test(withoutComments));
}

function add(issueList, file, message) {
  issueList.push({ file, message });
}

export function lintBaselines(rootInput = process.cwd()) {
  const root = resolve(rootInput);
  const errors = [];
  const warnings = [];
  const infos = [];
  const layout = detectLayout(root);

  if (!layout) {
    return {
      root,
      layout: "missing",
      status: "error",
      errors: [{ file: "-", message: "missing Compass baseline layout" }],
      warnings,
      infos,
    };
  }

  const files = listBaselines(root, layout.baselineDir);
  for (const file of files) {
    const relative = `${layout.baselineDir}/${file}`;
    const content = readFileSync(join(root, relative), "utf8");

    for (const meta of ["baseline-id", "baseline-paths", "verified-at", "code-anchor"]) {
      const value = readMeta(content, meta);
      if (!value || value.startsWith("<")) add(errors, relative, `missing ${meta}`);
    }

    if (hasPlaceholder(content)) add(errors, relative, "placeholder content remains");

    for (const section of requiredSections) {
      if (!content.includes(section)) {
        if (newStructureSections.has(section)) {
          add(
            warnings,
            relative,
            `旧版基线结构: missing core section: ${section}; 建议用户确认后说“用罗盘升级旧基线结构”，罗盘会先创建切片再升级`,
          );
        } else {
          add(warnings, relative, `missing core section: ${section}`);
        }
      }
    }

    const pathsRaw = readMeta(content, "baseline-paths");
    const paths = pathsRaw
      ? pathsRaw.split(",").map((item) => item.trim()).filter((item) => item && !item.startsWith("<"))
      : [];
    for (const path of paths) {
      if (!existsSync(join(root, path))) add(warnings, relative, `baseline path does not exist: ${path}`);
    }

    if (!/(当.+(→|->).+应|when.+(→|->).+)/i.test(content)) {
      add(warnings, relative, "behavior contract should contain 当 X → 应 Y style assertions");
    }
    if (!content.includes("[可测]")) {
      add(warnings, relative, "behavior contract has no [可测] assertion");
    }

    if (/历史/.test(content) && /历史[\s\S]{0,120}^\s*(?:-|1\.)\s*$/m.test(content)) {
      add(infos, relative, "history section looks empty");
    }
    if (/技术债/.test(content) && /技术债[\s\S]{0,120}^\s*(?:-|1\.)\s*$/m.test(content)) {
      add(infos, relative, "debt section looks empty");
    }
  }

  const status = errors.length ? "error" : warnings.length ? "warning" : "healthy";
  return { root, layout: layout.name, status, errors, warnings, infos };
}

export function formatBaselineLint(result) {
  const lines = [
    `Compass baseline lint: ${result.status}`,
    `Root: ${result.root}`,
    `Layout: ${result.layout}`,
  ];
  for (const issue of result.errors) lines.push(`ERROR ${issue.file}: baseline quality: ${issue.message}`);
  for (const issue of result.warnings) lines.push(`WARN ${issue.file}: baseline quality: ${issue.message}`);
  for (const issue of result.infos) lines.push(`INFO ${issue.file}: baseline quality: ${issue.message}`);
  return `${lines.join("\n")}\n`;
}

function readArg(args, name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  return args[index + 1] || null;
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isCli) {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    process.exit(0);
  }
  const result = lintBaselines(readArg(args, "--root") || process.cwd());
  if (args.includes("--json")) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    process.stdout.write(formatBaselineLint(result));
  }
  process.exit(result.errors.length ? 1 : 0);
}
