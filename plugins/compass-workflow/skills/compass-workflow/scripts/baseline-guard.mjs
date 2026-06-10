#!/usr/bin/env node
// 能力基线兜底 hook（Stop 事件）：
// 检测"某模块源码有未提交改动，但其能力基线文档未同步"，在对话收尾时提醒 /sync。
// 数据源：baseline 文件顶部的 `<!-- baseline-paths: a, b -->` 标注。
// 失败开放：任何异常一律 exit 0，绝不因 hook 自身问题卡住用户。
import { readFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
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
      if (!e.isFile() || !e.name.endsWith(".md") || e.name === "_template.md") continue;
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

    const srcTouched = changedPaths.some((c) => paths.some((p) => c.startsWith(p)));
    if (!srcTouched) continue;
    const baselineTouched = changedPaths.some(
      (c) => c.endsWith(`${layout.baselinePathFragment}/${f}`) || c === join(layout.baselinePathFragment, f),
    );
    if (baselineTouched) continue;
    const modName = f.replace(/\.md$/, "");
    if (inProgress.has(modName)) continue; // 该模块正被进行中的 cut 施工，静默
    stale.push(modName);
  }

  if (stale.length === 0) return 0;

  process.stderr.write(
    `[能力基线兜底] 这些模块的源码有未提交改动，但能力基线未同步：${stale.join("、")}。\n` +
      `请只用一两句话提醒用户：改完记得同步 <模块> 的基线，把新的代码状态写回去。\n` +
      `不要擅自执行 /sync、不要改基线或任何文件、不要继续别的工作；用户若表示先不 sync，照办即可。\n`,
  );
  return 2;
}

main()
  .then((code) => process.exit(code))
  .catch(() => process.exit(0));
