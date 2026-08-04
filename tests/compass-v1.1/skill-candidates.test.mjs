import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { pluginRoot } from "../compass-v1/helpers.mjs";

async function readSkill() {
  return readFile(
    join(pluginRoot, "skills", "compass-workflow", "SKILL.md"),
    "utf8",
  );
}

test("候选策略仅在罗盘激活后以现场高价值事件提议", async () => {
  const skill = await readSkill();

  assert.match(skill, /本任务已激活罗盘后[，,]才可[\s\S]*`propose_knowledge`/);
  assert.match(skill, /未激活罗盘的普通开发任务不得提议或沉淀认知/);
  assert.match(skill, /高价值触发信号包括/);
  assert.match(skill, /用户纠正了稳定的项目理解/);
  assert.match(skill, /不容易重新推导的根因/);
  assert.match(skill, /以下不是可沉淀认知[：:][\s\S]*普通任务进度/);
  assert.match(skill, /不要逐轮总结[\s\S]*不要保存完整会话/);
});

test("自动沉淀与例外候选都提供面向人的结果且失败不阻塞任务", async () => {
  const skill = await readSkill();

  assert.match(skill, /`automatic\/active`[\s\S]*不要求用户再机械确认/);
  assert.match(skill, /`review\/review-required`[\s\S]*用稳定编号展示/);
  assert.match(skill, /记录 ID 只放在末尾“技术信息”中/);
  assert.match(skill, /确认第 2 项/);
  assert.match(skill, /`list_candidates`/);
  assert.match(skill, /明确确认例外候选时才调用 `confirm_candidate`/);
  assert.match(skill, /拒绝时调用 `reject_candidate`/);
  assert.match(skill, /自动沉淀或例外审核失败时[，,]说明失败与降级路径[，,]但继续当前开发任务/);
});

test("候选工具具有完整 CLI 降级映射", async () => {
  const skill = await readSkill();

  for (const [tool, command] of [
    ["propose_knowledge", "propose-knowledge"],
    ["list_candidates", "list-candidates"],
    ["confirm_candidate", "confirm-candidate"],
    ["reject_candidate", "reject-candidate"],
  ]) {
    assert.match(
      skill,
      new RegExp("\\| `" + tool + "` \\| `" + command + "` \\|"),
    );
  }
});
