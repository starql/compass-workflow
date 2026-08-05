import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, realpath } from "node:fs/promises";
import test from "node:test";
import { join } from "node:path";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { createFixture, pluginRoot, writeProjectFile } from "../compass-v1/helpers.mjs";

const hookPath = join(pluginRoot, "scripts", "auto-learning-hook.mjs");

function runHook(fixture, input) {
  const cwd = input.cwd || fixture.projectRoot;
  const result = spawnSync(process.execPath, [hookPath], {
    cwd,
    env: fixture.env,
    input: JSON.stringify({ ...input, cwd }),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("项目授权后 UserPromptSubmit 首次注入完整上下文且同会话后续只注入静默提示", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });

  assert.deepEqual(runHook(fixture, { hook_event_name: "UserPromptSubmit", session_id: "sess-1", turn_id: "turn-1" }), {});
  const enabled = await service.run("configureAutoLearning", {
    cwd: fixture.projectRoot,
    enabled: true,
    mode: "trusted",
  });
  assert.equal(enabled.ok, true, JSON.stringify(enabled));

  const first = runHook(fixture, { hook_event_name: "UserPromptSubmit", session_id: "sess-2", turn_id: "turn-2" });
  assert.match(first.hookSpecificOutput.additionalContext, /持久授权罗盘自动学习/);
  assert.match(first.hookSpecificOutput.additionalContext, /complete_auto_learning_cycle/);
  assert.match(first.hookSpecificOutput.additionalContext, /不要输出/);

  const repeated = runHook(fixture, { hook_event_name: "UserPromptSubmit", session_id: "sess-2", turn_id: "turn-3" });
  assert.match(repeated.hookSpecificOutput.additionalContext, /complete_auto_learning_cycle/);
  assert.match(repeated.hookSpecificOutput.additionalContext, /静默/);
  assert.doesNotMatch(repeated.hookSpecificOutput.additionalContext, /持久授权罗盘自动学习/);
});

test("Stop 对未处理增量最多续跑一次并在完成后静默", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  await service.run("configureAutoLearning", { cwd: fixture.projectRoot, enabled: true });
  await writeProjectFile(
    fixture.projectRoot,
    "src/service.mjs",
    "export function authenticate(credentials) { return credentials?.token === true; }\n",
  );

  const first = runHook(fixture, { hook_event_name: "Stop", turn_id: "turn-3", stop_hook_active: false });
  assert.equal(first.decision, "block");
  assert.match(first.reason, /唯一一次 Stop 续跑/);
  assert.match(first.reason, /src\/service\.mjs/);
  assert.match(first.reason, /不要输出/);

  const repeated = runHook(fixture, { hook_event_name: "Stop", turn_id: "turn-3", stop_hook_active: false });
  assert.deepEqual(repeated, {});
  const continued = runHook(fixture, { hook_event_name: "Stop", turn_id: "turn-3", stop_hook_active: true });
  assert.deepEqual(continued, {});

  const completed = await service.run("completeAutoLearningCycle", { cwd: fixture.projectRoot });
  assert.equal(completed.ok, true, JSON.stringify(completed));
  assert.ok(completed.data.changedPaths.includes("src/service.mjs"));
  assert.deepEqual(runHook(fixture, { hook_event_name: "Stop", turn_id: "turn-4" }), {});
});

test("关闭自动学习后 Hook 保持完全静默", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  await service.run("configureAutoLearning", { cwd: fixture.projectRoot, enabled: true });
  await service.run("configureAutoLearning", { cwd: fixture.projectRoot, enabled: false });
  await writeProjectFile(fixture.projectRoot, "src/new.mjs", "export const value = true;\n");

  assert.deepEqual(runHook(fixture, { hook_event_name: "UserPromptSubmit", turn_id: "turn-5" }), {});
  assert.deepEqual(runHook(fixture, { hook_event_name: "Stop", turn_id: "turn-5" }), {});
});

test("父工作区绑定到唯一目标项目后新任务自动激活并完成周期", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const enabled = await service.run("configureAutoLearning", {
    cwd: fixture.projectRoot,
    workspaceCwd: fixture.fixtureRoot,
    enabled: true,
  });
  const canonicalWorkspaceRoot = await realpath(fixture.fixtureRoot);
  const canonicalProjectRoot = await realpath(fixture.projectRoot);
  assert.equal(enabled.ok, true, JSON.stringify(enabled));
  assert.equal(enabled.data.workspaceBinding.workspaceRoot, canonicalWorkspaceRoot);
  assert.equal(enabled.data.workspaceBinding.projectRoot, canonicalProjectRoot);

  const submitted = runHook(fixture, {
    cwd: fixture.fixtureRoot,
    hook_event_name: "UserPromptSubmit",
    turn_id: "turn-workspace-1",
  });
  assert.match(submitted.hookSpecificOutput.additionalContext, /持久授权罗盘自动学习/);
  assert.match(submitted.hookSpecificOutput.additionalContext, new RegExp(canonicalProjectRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  await writeProjectFile(fixture.projectRoot, "src/workspace-change.mjs", "export const workspaceChange = true;\n");
  const stopped = runHook(fixture, {
    cwd: fixture.fixtureRoot,
    hook_event_name: "Stop",
    turn_id: "turn-workspace-1",
  });
  assert.equal(stopped.decision, "block");
  assert.match(stopped.reason, /src\/workspace-change\.mjs/);
  assert.match(stopped.reason, /目标项目根目录/);

  const completed = await service.run("completeAutoLearningCycle", { cwd: fixture.fixtureRoot });
  assert.equal(completed.ok, true, JSON.stringify(completed));
  assert.equal(completed.data.root, canonicalProjectRoot);
  assert.ok(completed.data.changedPaths.includes("src/workspace-change.mjs"));
  assert.deepEqual(runHook(fixture, {
    cwd: fixture.fixtureRoot,
    hook_event_name: "Stop",
    turn_id: "turn-workspace-2",
  }), {});

  const status = await service.run("configureAutoLearning", { cwd: fixture.fixtureRoot });
  assert.equal(status.ok, true, JSON.stringify(status));
  assert.equal(status.data.workspaceBinding.workspaceRoot, canonicalWorkspaceRoot);
  assert.equal(status.data.root, canonicalProjectRoot);

  const disabled = await service.run("configureAutoLearning", {
    cwd: fixture.fixtureRoot,
    enabled: false,
  });
  assert.equal(disabled.ok, true, JSON.stringify(disabled));
  assert.equal(disabled.data.root, canonicalProjectRoot);
  assert.deepEqual(runHook(fixture, {
    cwd: fixture.fixtureRoot,
    hook_event_name: "UserPromptSubmit",
    turn_id: "turn-workspace-3",
  }), {});
});

test("工作区绑定不能越界且不会劫持其中其他 Git 项目", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const unrelated = join(fixture.fixtureRoot, "unrelated");
  await mkdir(unrelated);
  const rejected = await service.run("configureAutoLearning", {
    cwd: fixture.projectRoot,
    workspaceCwd: unrelated,
    enabled: true,
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.error.code, "invalid_input");

  await service.run("configureAutoLearning", {
    cwd: fixture.projectRoot,
    workspaceCwd: fixture.fixtureRoot,
    enabled: true,
  });
  await writeProjectFile(unrelated, "README.md", "other project\n");
  execFileSync("git", ["init", "-q"], { cwd: unrelated });
  execFileSync("git", ["config", "user.email", "compass-test@example.com"], { cwd: unrelated });
  execFileSync("git", ["config", "user.name", "Compass Test"], { cwd: unrelated });
  execFileSync("git", ["add", "."], { cwd: unrelated });
  execFileSync("git", ["commit", "-qm", "test: 初始化其他项目"], { cwd: unrelated });
  assert.deepEqual(runHook(fixture, {
    cwd: unrelated,
    hook_event_name: "UserPromptSubmit",
    turn_id: "turn-other-project",
  }), {});
});
