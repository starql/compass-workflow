#!/usr/bin/env node
// 能力基线兜底 hook（Stop 事件）：
// 检测"某模块源码有未提交改动，但其能力基线文档未同步"，在对话收尾时提醒罗盘同步。
// 数据源：baseline 文件顶部的 `<!-- baseline-paths: a, b -->` 标注。
// 失败开放：任何异常一律 exit 0，绝不因 hook 自身问题卡住用户。
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";

function readStdin() {
  return new Promise((resolve) => {
    let raw = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => (raw += d));
    process.stdin.on("end", () => resolve(raw));
    setTimeout(() => resolve(raw), 2000);
  });
}

async function main() {
  const strict = process.argv.includes("--strict");
  const raw = await readStdin();
  let input = {};
  try {
    input = JSON.parse(raw || "{}");
  } catch {
    return 0;
  }
  if (input.stop_hook_active === true) return 0;

  const cwd = input.cwd || process.cwd();

  let changedRaw = "";
  try {
    changedRaw = execSync("git -c core.quotepath=false status --porcelain -uall", {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return 0;
  }

  const changedPaths = changedRaw
    .split("\n")
    .map((l) => l.slice(3).trim())
    .filter(Boolean)
    .flatMap((p) => (p.includes(" -> ") ? p.split(" -> ") : [p]))
    .map((p) => p.replace(/^"|"$/g, ""));
  if (changedPaths.length === 0) return 0;

  const layoutCandidates = [
    {
      baselineDir: join(cwd, "docs/compass/baselines"),
      cutsDir: join(cwd, "docs/compass/cuts"),
      baselinePathFragment: "compass/baselines",
    },
    {
      baselineDir: join(cwd, "docs/能力基线"),
      cutsDir: join(cwd, "docs/superpowers/plans"),
      baselinePathFragment: "docs/能力基线",
    },
  ];
  const layout = layoutCandidates.find((candidate) => {
    try {
      return readdirSync(candidate.baselineDir).some((f) => f.endsWith(".md"));
    } catch {
      return false;
    }
  });
  if (!layout) return 0;

  const baselineDir = layout.baselineDir;
  let files = [];
  try {
    files = readdirSync(baselineDir).filter((f) => f.endsWith(".md") && !f.startsWith("_"));
  } catch {
    return 0;
  }

  // 进行中的 cut（未归档到 archive/）声明的施工模块——对它们静默，避免中途态被 nag。
  const inProgress = new Set();
  try {
    const cutsDir = layout.cutsDir;
    for (const e of readdirSync(cutsDir, { withFileTypes: true })) {
      if (!e.isFile() || !e.name.endsWith(".md") || e.name === "_模板.md") continue;
      let pc = "";
      try {
        pc = readFileSync(join(cutsDir, e.name), "utf8");
      } catch {
        continue;
      }
      const pm = pc.match(/baseline-module:\s*([^>]+?)\s*-->/);
      if (!pm) continue;
      pm[1]
        .split(/[、,，]/)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith("<"))
        .forEach((s) => inProgress.add(s));
    }
  } catch {
    // 没有 cuts 目录就忽略
  }

  const stale = [];
  for (const f of files) {
    let content = "";
    try {
      content = readFileSync(join(baselineDir, f), "utf8");
    } catch {
      continue;
    }
    const m = content.match(/baseline-paths:\s*([^>]+?)\s*-->/);
    if (!m) continue;
    const paths = m[1]
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith("<"));
    if (paths.length === 0) continue;

    const touchedPaths = changedPaths.filter((c) => paths.some((p) => c.startsWith(p)));
    if (touchedPaths.length === 0) continue;
    const baselineTouched = changedPaths.some(
      (c) => c.endsWith(`${layout.baselinePathFragment}/${f}`) || c === join(layout.baselinePathFragment, f),
    );
    if (baselineTouched) continue;
    const modName = f.replace(/\.md$/, "");
    if (inProgress.has(modName)) continue; // 该模块正被进行中的 cut 施工，静默
    // 过滤低风险路径，计数真正的源码改动
    const meaningfulPaths = touchedPaths.filter((p) => !isLowRiskPath(p));
    if (meaningfulPaths.length === 0) continue;
    // 非 strict 模式：单文件改动属于日常工作噪音，不提醒
    if (!strict && meaningfulPaths.length < 2) continue;
    stale.push(modName);
  }

  if (stale.length === 0) return 0;

  const fingerprint = createHash("sha1")
    .update(JSON.stringify({ cwd, stale: stale.slice().sort(), changed: changedPaths.slice().sort() }))
    .digest("hex");
  if (!strict && seenRecently(cwd, fingerprint)) return 0;

  process.stderr.write(formatReminder(stale, strict));
  return 2;
}

function seenRecently(cwd, fingerprint) {
  try {
    const cacheDir = join(tmpdir(), "compass-baseline-guard");
    mkdirSync(cacheDir, { recursive: true });
    const key = createHash("sha1").update(cwd).digest("hex");
    const cachePath = join(cacheDir, `${key}.txt`);
    if (existsSync(cachePath) && readFileSync(cachePath, "utf8").trim() === fingerprint) return true;
    writeFileSync(cachePath, `${fingerprint}\n`);
  } catch {
    return false;
  }
  return false;
}

function summarizeModules(modules) {
  if (modules.length <= 3) return modules.join("、");
  return `${modules.slice(0, 3).join("、")} 等 ${modules.length} 个模块`;
}

function isLowRiskPath(path) {
  const lower = path.toLowerCase();
  return [
    /(^|\/)(__tests__|tests?|test|spec)\//,
    /(^|\/)[^/]+\.(test|spec)\.[cm]?[jt]sx?$/,
    /\.(md|mdx|css|scss|less|styl|snap|png|jpe?g|gif|svg|webp)$/i,
    /(^|\/)(readme|changelog|license)(\.[^/]*)?$/i,
  ].some((pattern) => pattern.test(lower));
}

function formatReminder(stale, strict) {
  const modules = summarizeModules(stale);
  if (strict) {
    return `罗盘强提醒：提交/发版前请先说“罗盘同步 ${modules} 基线”，或明确决定暂不同步。\n`;
  }
  return `罗盘提醒：${modules} 有源码改动。若本次改变了基线断言，收尾前说“罗盘同步 ${modules} 基线”；小 bug、小样式、文案或测试补充可延迟同步或跳过。\n`;
}

main()
  .then((code) => process.exit(code))
  .catch(() => process.exit(0));
