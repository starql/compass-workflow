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
  assert.match(skill, /未激活罗盘的普通开发任务不得生成候选/);
  assert.match(skill, /高价值触发信号包括/);
  assert.match(skill, /用户纠正了稳定的项目理解/);
  assert.match(skill, /不容易重新推导的根因/);
  assert.match(skill, /以下不是候选[：:][\s\S]*普通任务进度/);
  assert.match(skill, /不要逐轮总结[\s\S]*不要保存完整会话/);
});

test("候选策略要求展示审核信息且失败不阻塞任务", async () => {
  const skill = await readSkill();

  assert.match(skill, /展示候选 ID、动作原因和当前状态/);
  assert.match(skill, /`list_candidates`/);
  assert.match(skill, /确认候选时调用 `confirm_candidate`/);
  assert.match(skill, /拒绝时调用 `reject_candidate`/);
  assert.match(skill, /失败时[，,]说明失败与降级路径[，,]但继续当前开发任务/);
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
