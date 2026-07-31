import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { pluginRoot } from "../compass-v1/helpers.mjs";

async function skill() {
  return readFile(join(pluginRoot, "skills", "compass-workflow", "SKILL.md"), "utf8");
}

test("brief 只按需加载一个相关文档提示，普通理解默认进入渐进文档", async () => {
  const source = await skill();
  assert.match(source, /`documentHints`[\s\S]*最多选择一个提示调用 `get_project_document`/);
  assert.match(source, /理解项目整体[\s\S]*直接调用 `get_project_document`/);
  assert.match(source, /内部负责 stale review[\s\S]*不要预先重复调用 `review_stale`/);
  assert.match(source, /只有用户明确要求“关系图”“项目地图”或“模块地图”时才使用 `get_project_map`/);
});

test("coverage、模块身份和主动可视化都受明确门槛约束", async () => {
  const source = await skill();
  assert.match(source, /只在实际查看过项目内路径后调用 `update_coverage`/);
  assert.match(source, /不得根据目录名或相似名称自动合并模块/);
  assert.match(source, /同一任务主动展示最多一次/);
  assert.match(source, /普通事实修订、no-op[\s\S]*不主动生成图/);
});

test("1.2 工具具有完整 CLI 降级映射", async () => {
  const source = await skill();
  for (const [tool, command] of [
    ["update_coverage", "update-coverage"],
    ["upsert_project_module", "upsert-project-module"],
    ["get_project_document", "project-document"],
  ]) {
    assert.match(source, new RegExp(`\\| \`${tool}\` \\| \`${command}\` \\|`));
  }
});
