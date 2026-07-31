import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { pluginRoot } from "../compass-v1/helpers.mjs";

async function readSkill() {
  return readFile(join(pluginRoot, "skills", "compass-workflow", "SKILL.md"), "utf8");
}

test("维护流程要求显式罗盘激活、先提议且由用户确认", async () => {
  const skill = await readSkill();
  assert.match(skill, /仅在本任务已经明确激活罗盘时/);
  assert.match(skill, /AI 只能提议[，,]未经用户明确确认不得调用 `confirm_record_maintenance`/);
  assert.match(skill, /active 记录[，,]提出 revise 或 retire 前必须先调用 `get_record_history`/);
  assert.match(skill, /跨任务继续处理时[，,]先调用 `list_record_maintenance_candidates`/);
  assert.match(skill, /绝不自动生成项目文档、关系图或地图/);
  assert.match(skill, /不得阻塞用户的普通开发任务/);
});

test("维护工具与 CLI 降级映射完整", async () => {
  const skill = await readSkill();
  for (const [tool, command] of [
    ["get_review_queue", "review-queue"],
    ["propose_record_maintenance", "propose-record-maintenance"],
    ["list_record_maintenance_candidates", "list-record-maintenance-candidates"],
    ["confirm_record_maintenance", "confirm-record-maintenance"],
    ["reject_record_maintenance", "reject-record-maintenance"],
    ["get_record_history", "record-history"],
  ]) {
    assert.match(skill, new RegExp("\\| `" + tool + "` \\| `" + command + "` \\|"));
  }
});
