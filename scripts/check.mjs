#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const failures = [];

function absolute(path) {
  return join(repoRoot, path);
}

function read(path) {
  return readFileSync(absolute(path), "utf8");
}

function json(path) {
  return JSON.parse(read(path));
}

function check(name, assertion) {
  try {
    assertion();
    process.stdout.write(`ok - ${name}\n`);
  } catch (error) {
    failures.push({ name, message: error.message });
    process.stderr.write(`not ok - ${name}\n  ${error.message}\n`);
  }
}

function requirePaths(paths) {
  for (const path of paths) {
    if (!existsSync(absolute(path))) throw new Error(`缺少分发文件：${path}`);
  }
}

check("JSON 清单可以解析", () => {
  for (const path of [
    "package.json",
    ".agents/plugins/marketplace.json",
    ".claude-plugin/marketplace.json",
    "plugins/compass-workflow/.codex-plugin/plugin.json",
    "plugins/compass-workflow/.claude-plugin/plugin.json",
    "plugins/compass-workflow/.mcp.json",
    "plugins/compass-workflow/hooks/hooks.json",
  ]) json(path);
});

check("版本号保持一致", () => {
  const expected = json("package.json").version;
  const codexVersion = json("plugins/compass-workflow/.codex-plugin/plugin.json").version;
  const escapedExpected = expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!new RegExp(`^${escapedExpected}(?:\\+codex\\.[a-z0-9-]+)?$`).test(codexVersion)) {
    throw new Error(`Codex 插件版本 ${codexVersion || "缺失"} 与 package ${expected} 不一致`);
  }
  const versions = [
    ["Claude 插件", json("plugins/compass-workflow/.claude-plugin/plugin.json").version],
    ["Codex 市场", json(".agents/plugins/marketplace.json").plugins?.[0]?.version],
    ["Claude 市场", json(".claude-plugin/marketplace.json").plugins?.[0]?.version],
  ];
  for (const [name, version] of versions) {
    if (version !== expected) throw new Error(`${name}版本 ${version || "缺失"} 与 package ${expected} 不一致`);
  }
  if (!read("plugins/compass-workflow/core/constants.mjs").includes(`PRODUCT_VERSION = "${expected}"`)) {
    throw new Error("Core PRODUCT_VERSION 与 package 版本不一致");
  }
});

check("最小闭环分发文件完整", () => {
  requirePaths([
    "plugins/compass-workflow/core/evidence.mjs",
    "plugins/compass-workflow/core/query.mjs",
    "plugins/compass-workflow/core/candidates.mjs",
    "plugins/compass-workflow/core/cognitive-model.mjs",
    "plugins/compass-workflow/core/coverage.mjs",
    "plugins/compass-workflow/core/documents.mjs",
    "plugins/compass-workflow/core/document-store.mjs",
    "plugins/compass-workflow/core/profile.mjs",
    "plugins/compass-workflow/core/presentation.mjs",
    "plugins/compass-workflow/core/auto-learning.mjs",
    "plugins/compass-workflow/core/validation.mjs",
    "plugins/compass-workflow/core/record-fingerprint.mjs",
    "plugins/compass-workflow/core/review-queue.mjs",
    "plugins/compass-workflow/core/maintenance-candidates.mjs",
    "plugins/compass-workflow/core/revision-store.mjs",
    "plugins/compass-workflow/core/revision-doctor.mjs",
    "plugins/compass-workflow/core/relations.mjs",
    "plugins/compass-workflow/core/views.mjs",
    "plugins/compass-workflow/core/service.mjs",
    "plugins/compass-workflow/scripts/compass-cli.mjs",
    "plugins/compass-workflow/scripts/auto-learning-hook.mjs",
    "plugins/compass-workflow/skills/compass-workflow/SKILL.md",
    "plugins/compass-workflow/mcp/src/server.mjs",
    "plugins/compass-workflow/mcp/dist/server.mjs",
    "tests/compass-v1/knowledge-visual-loop.test.mjs",
    "tests/compass-v1/bundle-contract.test.mjs",
    "tests/compass-v1/mcp.test.mjs",
    "tests/compass-v1.1/candidate-contract.test.mjs",
    "tests/compass-v1.1/candidate-planner.test.mjs",
    "tests/compass-v1.1/candidate-review.test.mjs",
    "tests/compass-v1.1/candidate-views.test.mjs",
    "tests/compass-v1.1/evidence-query-regressions.test.mjs",
    "tests/compass-v1.1/adapters-candidates.test.mjs",
    "tests/compass-v1.1/skill-candidates.test.mjs",
    "tests/compass-v1.2/profile-transaction.test.mjs",
    "tests/compass-v1.2/coverage-contract.test.mjs",
    "tests/compass-v1.2/cognitive-model.test.mjs",
    "tests/compass-v1.2/document-renderer.test.mjs",
    "tests/compass-v1.2/incremental-documents.test.mjs",
    "tests/compass-v1.2/document-safety.test.mjs",
    "tests/compass-v1.2/service-documents.test.mjs",
    "tests/compass-v1.2/adapters-documents.test.mjs",
    "tests/compass-v1.2/skill-documents.test.mjs",
    "tests/compass-v1.2/real-acceptance.test.mjs",
    "tests/compass-v1.3/review-queue.test.mjs",
    "tests/compass-v1.3/maintenance-candidate-contract.test.mjs",
    "tests/compass-v1.3/maintenance-confirmation.test.mjs",
    "tests/compass-v1.3/maintenance-concurrency.test.mjs",
    "tests/compass-v1.3/maintenance-fault-injection.test.mjs",
    "tests/compass-v1.3/revision-store.test.mjs",
    "tests/compass-v1.3/doctor-history.test.mjs",
    "tests/compass-v1.3/adapters-maintenance.test.mjs",
    "tests/compass-v1.3/mcp-maintenance.test.mjs",
    "tests/compass-v1.3/skill-maintenance.test.mjs",
    "tests/compass-v1.6/auto-learning-hook.test.mjs",
    "docs/product/modules/progressive-documents.md",
  ]);
  if (statSync(absolute("plugins/compass-workflow/mcp/dist/server.mjs")).size < 1_000) {
    throw new Error("MCP 单文件构建产物异常");
  }
});

check("Codex 插件正确接入 Skill 与 MCP", () => {
  const manifest = json("plugins/compass-workflow/.codex-plugin/plugin.json");
  if (manifest.skills !== "./skills/") throw new Error("skills 必须指向 ./skills/");
  if (manifest.mcpServers !== "./.mcp.json") throw new Error("mcpServers 必须指向 ./.mcp.json");
  const config = json("plugins/compass-workflow/.mcp.json");
  if (config.mcpServers?.compass?.command !== "node") throw new Error("MCP command 必须是 node");
  if (!config.mcpServers?.compass?.args?.includes("./mcp/dist/server.mjs")) {
    throw new Error("MCP 配置未指向单文件构建产物");
  }
  if (config.mcpServers?.compass?.cwd !== ".") throw new Error("MCP cwd 必须是插件根目录");
});

check("插件只注册受控自动学习 Hook", () => {
  const hooks = json("plugins/compass-workflow/hooks/hooks.json");
  const source = JSON.stringify(hooks);
  for (const event of ["UserPromptSubmit", "Stop"]) {
    if (!hooks.hooks?.[event]?.length) throw new Error(`缺少 ${event} 自动学习 Hook`);
  }
  for (const phrase of ["auto-learning-hook.mjs", "timeout"]) {
    if (!source.includes(phrase)) throw new Error(`自动学习 Hook 缺少：${phrase}`);
  }
  if (source.includes('"async":true')) throw new Error("自动学习 Hook 不应启动不可去重的异步进程");
});

check("分发包不包含旧罗盘运行时", () => {
  for (const path of [
    "plugins/compass-workflow/skills/compass-workflow/scripts",
    "plugins/compass-workflow/skills/compass-workflow/references",
    "plugins/compass-workflow/core/migration.mjs",
    "plugins/compass-workflow/scripts/compass-migrate-v1.mjs",
    "scripts/codex-thread-export.mjs",
  ]) {
    if (existsSync(absolute(path))) throw new Error(`仍存在旧运行时：${path}`);
  }
  const cli = read("plugins/compass-workflow/scripts/compass-cli.mjs");
  for (const command of ["migrate-plan", "migrationPlan"]) {
    if (cli.includes(command)) throw new Error(`CLI 仍包含旧迁移入口：${command}`);
  }
});

check("唯一 Skill 已切换到项目认知闭环", () => {
  const skill = read("plugins/compass-workflow/skills/compass-workflow/SKILL.md");
  for (const phrase of ["明确", "罗盘", "记住", "查看", "事实", "关系", "项目地图", "待复查", "stop_hook_active"]) {
    if (!skill.includes(phrase)) throw new Error(`Skill 缺少关键契约：${phrase}`);
  }
  for (const retired of ["罗盘开工", "罗盘收工", "罗盘目标", "实施切片", "切片审阅"]) {
    if (skill.includes(retired)) throw new Error(`Skill 仍包含旧入口：${retired}`);
  }
});

check("Core 与 CLI 保持零运行时依赖", () => {
  const files = [
    "plugins/compass-workflow/core/atomic-store.mjs",
    "plugins/compass-workflow/core/auto-learning.mjs",
    "plugins/compass-workflow/core/baseline.mjs",
    "plugins/compass-workflow/core/candidates.mjs",
    "plugins/compass-workflow/core/cognitive-model.mjs",
    "plugins/compass-workflow/core/constants.mjs",
    "plugins/compass-workflow/core/coverage.mjs",
    "plugins/compass-workflow/core/documents.mjs",
    "plugins/compass-workflow/core/document-store.mjs",
    "plugins/compass-workflow/core/errors.mjs",
    "plugins/compass-workflow/core/evidence.mjs",
    "plugins/compass-workflow/core/memories.mjs",
    "plugins/compass-workflow/core/paths.mjs",
    "plugins/compass-workflow/core/privacy.mjs",
    "plugins/compass-workflow/core/profile.mjs",
    "plugins/compass-workflow/core/project-identity.mjs",
    "plugins/compass-workflow/core/query.mjs",
    "plugins/compass-workflow/core/recall.mjs",
    "plugins/compass-workflow/core/record-schema.mjs",
    "plugins/compass-workflow/core/record-fingerprint.mjs",
    "plugins/compass-workflow/core/relations.mjs",
    "plugins/compass-workflow/core/review-queue.mjs",
    "plugins/compass-workflow/core/maintenance-candidates.mjs",
    "plugins/compass-workflow/core/revision-store.mjs",
    "plugins/compass-workflow/core/revision-doctor.mjs",
    "plugins/compass-workflow/core/service.mjs",
    "plugins/compass-workflow/core/views.mjs",
    "plugins/compass-workflow/core/validation.mjs",
    "plugins/compass-workflow/scripts/compass-cli.mjs",
    "plugins/compass-workflow/scripts/auto-learning-hook.mjs",
    "plugins/compass-workflow/scripts/compass-doctor.mjs",
    "plugins/compass-workflow/scripts/compass-export.mjs",
  ];
  for (const path of files) {
    const source = read(path);
    for (const match of source.matchAll(/from\s+["']([^"']+)["']/g)) {
      if (!match[1].startsWith(".") && !match[1].startsWith("node:")) {
        throw new Error(`${path} 引入了运行时依赖：${match[1]}`);
      }
    }
  }
});

check("MCP 构建产物不依赖仓库 node_modules", () => {
  const bundle = read("plugins/compass-workflow/mcp/dist/server.mjs");
  for (const specifier of ["@modelcontextprotocol/sdk", "zod/v4", "node_modules/"]) {
    if (bundle.includes(`from "${specifier}`) || bundle.includes(`from '${specifier}`)) {
      throw new Error(`MCP 产物仍包含外部导入：${specifier}`);
    }
  }
});

check("README 描述最新核心价值和实现边界", () => {
  const readme = read("README.md");
  for (const phrase of ["持续生长的项目认知系统", "事实关系", "可视化视图", "渐进", "MVP 验收标准"]) {
    if (!readme.includes(phrase)) throw new Error(`README 缺少：${phrase}`);
  }
});

check("1.1 候选学习闭环已接入分发层", () => {
  const mcp = read("plugins/compass-workflow/mcp/src/server.mjs");
  const cli = read("plugins/compass-workflow/scripts/compass-cli.mjs");
  const skill = read("plugins/compass-workflow/skills/compass-workflow/SKILL.md");
  for (const [tool, command] of [
    ["propose_knowledge", "propose-knowledge"],
    ["list_candidates", "list-candidates"],
    ["confirm_candidate", "confirm-candidate"],
    ["reject_candidate", "reject-candidate"],
  ]) {
    if (!mcp.includes(`name: "${tool}"`)) throw new Error(`MCP 缺少候选工具：${tool}`);
    if (!cli.includes(`"${command}"`)) throw new Error(`CLI 缺少候选命令：${command}`);
    if (!skill.includes(`\`${tool}\``)) throw new Error(`Skill 缺少候选策略：${tool}`);
  }
});

check("1.2 渐进式可视化文档已接入分发层", () => {
  const mcp = read("plugins/compass-workflow/mcp/src/server.mjs");
  const cli = read("plugins/compass-workflow/scripts/compass-cli.mjs");
  const skill = read("plugins/compass-workflow/skills/compass-workflow/SKILL.md");
  for (const [tool, command] of [
    ["update_coverage", "update-coverage"],
    ["upsert_project_module", "upsert-project-module"],
    ["get_project_document", "project-document"],
  ]) {
    if (!mcp.includes(`name: "${tool}"`)) throw new Error(`MCP 缺少 1.2 工具：${tool}`);
    if (!cli.includes(`"${command}"`)) throw new Error(`CLI 缺少 1.2 命令：${command}`);
    if (!skill.includes(`\`${tool}\``)) throw new Error(`Skill 缺少 1.2 策略：${tool}`);
  }
  for (const phrase of ["documentHints", "derived/documents", "outputFingerprint"]) {
    const sources = [
      read("plugins/compass-workflow/core/recall.mjs"),
      read("plugins/compass-workflow/core/document-store.mjs"),
      read("docs/product/modules/progressive-documents.md"),
    ].join("\n");
    if (!sources.includes(phrase)) throw new Error(`1.2 实现缺少关键契约：${phrase}`);
  }
});

check("1.3 可信认知维护闭环已接入分发层", () => {
  const mcp = read("plugins/compass-workflow/mcp/src/server.mjs");
  const cli = read("plugins/compass-workflow/scripts/compass-cli.mjs");
  const skill = read("plugins/compass-workflow/skills/compass-workflow/SKILL.md");
  for (const [tool, command] of [
    ["get_review_queue", "review-queue"],
    ["propose_record_maintenance", "propose-record-maintenance"],
    ["list_record_maintenance_candidates", "list-record-maintenance-candidates"],
    ["confirm_record_maintenance", "confirm-record-maintenance"],
    ["reject_record_maintenance", "reject-record-maintenance"],
    ["get_record_history", "record-history"],
  ]) {
    if (!mcp.includes(`name: "${tool}"`)) throw new Error(`MCP 缺少 1.3 工具：${tool}`);
    if (!cli.includes(`"${command}"`)) throw new Error(`CLI 缺少 1.3 命令：${command}`);
    if (!skill.includes(`\`${tool}\``)) throw new Error(`Skill 缺少 1.3 策略：${tool}`);
  }
  for (const phrase of ["有界复核队列", "用户明确确认", "不可变 revision", "跨任务"]) {
    if (!skill.includes(phrase)) throw new Error(`Skill 缺少 1.3 维护契约：${phrase}`);
  }
});

check("1.4 有证据行为场景已接入分发层", () => {
  const mcp = read("plugins/compass-workflow/mcp/src/server.mjs");
  const cli = read("plugins/compass-workflow/scripts/compass-cli.mjs");
  const skill = read("plugins/compass-workflow/skills/compass-workflow/SKILL.md");
  const sources = [
    read("plugins/compass-workflow/core/scenarios.mjs"),
    read("plugins/compass-workflow/core/scenario-renderer.mjs"),
    read("plugins/compass-workflow/core/service.mjs"),
  ].join("\n");
  if (!mcp.includes('name: "get_behavior_view"')) throw new Error("MCP 缺少 1.4 时序视图工具。");
  if (!cli.includes('"behavior-view"')) throw new Error("CLI 缺少 1.4 时序视图命令。");
  for (const phrase of ["有证据行为场景", "get_behavior_view", "不得从无序关系猜测顺序"]) if (!skill.includes(phrase)) throw new Error(`Skill 缺少 1.4 契约：${phrase}`);
  for (const phrase of ["verifyScenarioRecord", "relationDependencyFingerprint", "sequenceDiagram"]) if (!sources.includes(phrase)) throw new Error(`1.4 实现缺少关键契约：${phrase}`);
});

check("1.5 分级可信自动沉淀已接入分发层", () => {
  const mcp = read("plugins/compass-workflow/mcp/src/server.mjs");
  const skill = read("plugins/compass-workflow/skills/compass-workflow/SKILL.md");
  const candidates = read("plugins/compass-workflow/core/candidates.mjs");
  const service = read("plugins/compass-workflow/core/service.mjs");
  for (const phrase of ["可靠认知自动沉淀", "例外审核"]) {
    if (!mcp.includes(phrase) && !skill.includes(phrase)) throw new Error(`1.5 分发层缺少：${phrase}`);
  }
  for (const phrase of ["classifyCandidateSettlement", "explicit-user-statement", "verified-evidence", "auto-settle-candidate"]) {
    if (!`${candidates}\n${service}`.includes(phrase)) throw new Error(`1.5 Core 缺少关键契约：${phrase}`);
  }
});

check("1.6 有界自动学习 Hook 已接入分发层", () => {
  const mcp = read("plugins/compass-workflow/mcp/src/server.mjs");
  const service = read("plugins/compass-workflow/core/service.mjs");
  const hook = read("plugins/compass-workflow/scripts/auto-learning-hook.mjs");
  const skill = read("plugins/compass-workflow/skills/compass-workflow/SKILL.md");
  for (const phrase of ["configure_auto_learning", "complete_auto_learning_cycle"]) {
    if (!mcp.includes(phrase) || !skill.includes(phrase)) throw new Error(`1.6 对外契约缺少：${phrase}`);
  }
  for (const phrase of ["prepareAutoLearningStop", "lastProcessedFingerprint", "resolveWorkspaceBinding", "workspaceCwd", "stop_hook_active", "turn_id"]) {
    if (!`${service}\n${hook}`.includes(phrase)) throw new Error(`1.6 有界 Hook 缺少：${phrase}`);
  }
});

check("最小闭环方案已纳入仓库", () => {
  requirePaths([
    "docs/superpowers/plans/2026-07-30-compass-minimum-knowledge-visual-loop.md",
    "docs/superpowers/plans/2026-07-30-compass-v1.1-candidate-learning.md",
    "docs/research/compass-v1.1-source-audit.md",
    "docs/research/compass-v1.2-cognitive-skeleton-source-audit.md",
    "docs/superpowers/plans/2026-07-30-compass-v1.2-progressive-visual-docs.md",
    "docs/research/compass-v1.3-trusted-knowledge-maintenance-source-audit.md",
    "docs/superpowers/plans/2026-07-31-compass-v1.3-trusted-knowledge-maintenance.md",
    "docs/research/compass-v1.4-behavior-views-source-audit.md",
    "docs/research/compass-v1.4-existing-logic-map.md",
    "docs/superpowers/plans/2026-07-31-compass-v1.4-evidence-backed-behavior-scenarios.md",
    "docs/superpowers/plans/2026-08-03-compass-v1.5-tiered-auto-settlement.md",
    "docs/superpowers/plans/2026-08-03-compass-v1.6-bounded-auto-learning-hook.md",
  ]);
});

if (failures.length) {
  process.stderr.write(`\n${failures.length} 项检查失败。\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("\n全部检查通过。\n");
}
