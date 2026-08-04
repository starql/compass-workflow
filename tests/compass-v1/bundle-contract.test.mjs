import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { pluginRoot, readJson, repoRoot } from "./helpers.mjs";

test("插件分发包声明独立 MCP 服务和受控自动学习 Hook", async () => {
  const packageJson = await readJson(join(repoRoot, "package.json"));
  const codexManifest = await readJson(
    join(pluginRoot, ".codex-plugin", "plugin.json"),
  );
  const claudeManifest = await readJson(
    join(pluginRoot, ".claude-plugin", "plugin.json"),
  );
  const mcpConfig = await readJson(join(pluginRoot, ".mcp.json"));
  const hooks = await readJson(join(pluginRoot, "hooks", "hooks.json"));

  const escapedVersion = packageJson.version.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&",
  );
  assert.match(
    codexManifest.version,
    new RegExp(`^${escapedVersion}(?:\\+codex\\.[a-z0-9-]+)?$`),
  );
  assert.equal(claudeManifest.version, packageJson.version);
  assert.equal(codexManifest.mcpServers, "./.mcp.json");
  assert.deepEqual(Object.keys(mcpConfig), ["mcpServers"]);
  assert.deepEqual(Object.keys(mcpConfig.mcpServers), ["compass"]);
  assert.equal(mcpConfig.mcpServers.compass.command, "node");
  assert.ok(
    mcpConfig.mcpServers.compass.args.some(
      (argument) => argument === "./mcp/dist/server.mjs",
    ),
    "MCP 配置应从插件根目录启动单文件构建产物",
  );
  assert.equal(mcpConfig.mcpServers.compass.cwd, ".");
  assert.deepEqual(Object.keys(hooks.hooks || {}).sort(), ["Stop", "UserPromptSubmit"]);
  for (const event of ["Stop", "UserPromptSubmit"]) {
    const handlers = hooks.hooks[event].flatMap((group) => group.hooks || []);
    assert.equal(handlers.length, 1);
    assert.equal(handlers[0].type, "command");
    assert.match(handlers[0].command, /auto-learning-hook\.mjs/);
    assert.ok(handlers[0].timeout <= 5, `${event} Hook 必须保持短超时`);
  }

  const sourcePath = join(pluginRoot, "mcp", "src", "server.mjs");
  const bundlePath = join(pluginRoot, "mcp", "dist", "server.mjs");
  await access(sourcePath);
  await access(bundlePath);

  const bundle = await readFile(bundlePath, "utf8");
  const imports = [
    ...bundle.matchAll(/\bfrom\s+["']([^"']+)["']/g),
    ...bundle.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g),
  ].map((match) => match[1]);
  assert.ok(
    imports.every((specifier) => specifier.startsWith("node:")),
    `MCP 分发产物不应依赖插件外部 npm 包：${imports.join(", ")}`,
  );
  assert.doesNotMatch(bundle, /\.\.\/\.\.\/core\//);
});

test("Skill 只暴露新版罗盘、记住、查看交互", async () => {
  const skill = await readFile(
    join(pluginRoot, "skills", "compass-workflow", "SKILL.md"),
    "utf8",
  );
  const agentConfig = await readFile(
    join(
      pluginRoot,
      "skills",
      "compass-workflow",
      "agents",
      "openai.yaml",
    ),
    "utf8",
  );
  const headings = skill
    .split(/\r?\n/)
    .filter((line) => /^#{1,4}\s/.test(line))
    .join("\n");

  for (const entry of ["罗盘", "记住", "查看"]) {
    assert.match(headings, new RegExp(entry), `Skill 应包含“${entry}”入口`);
  }
  for (const legacyEntry of ["开工", "收工", "目标", "切片", "同步", "审计"]) {
    assert.doesNotMatch(
      headings,
      new RegExp(`^#{1,4}\\s+(?:\\d+(?:\\.\\d+)*\\s*)?${legacyEntry}(?:\\s|$)`, "m"),
      `Skill 不应继续暴露旧版“${legacyEntry}”顶层入口`,
    );
  }
  assert.match(skill, /get_project_brief/);
  assert.match(skill, /review_stale/);
  assert.match(skill, /get_project_map/);
  assert.match(skill, /不读取或修改[\s\S]*AGENTS\.md[\s\S]*CLAUDE\.md/);
  assert.match(agentConfig, /allow_implicit_invocation:\s*true/);
  assert.match(agentConfig, /\$compass-workflow/);
});

test("分发包不再包含旧罗盘运行时", async () => {
  for (const path of [
    join(pluginRoot, "skills", "compass-workflow", "scripts"),
    join(pluginRoot, "skills", "compass-workflow", "references"),
    join(pluginRoot, "core", "migration.mjs"),
    join(pluginRoot, "scripts", "compass-migrate-v1.mjs"),
  ]) {
    await assert.rejects(access(path), { code: "ENOENT" });
  }

  const cli = await readFile(
    join(pluginRoot, "scripts", "compass-cli.mjs"),
    "utf8",
  );
  assert.doesNotMatch(cli, /migrate-plan|migrationPlan/);
});
