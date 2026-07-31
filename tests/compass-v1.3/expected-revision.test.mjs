import assert from "node:assert/strict";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { createFixture, baselineInput } from "../compass-v1/helpers.mjs";

test("expectedRevision 省略时兼容，匹配时更新，不匹配时返回 revision_conflict", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ home: fixture.compassHome });
  const created = await service.run("upsertBaseline", {
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  assert.equal(created.ok, true);

  const matched = await service.run("upsertBaseline", {
    cwd: fixture.projectRoot,
    ...baselineInput({ id: created.data.id, content: "认证服务负责校验调用方提供的令牌。" }),
    expectedRevision: created.data.revision,
  });
  assert.equal(matched.ok, true);

  const conflict = await service.run("upsertBaseline", {
    cwd: fixture.projectRoot,
    ...baselineInput({ id: created.data.id, content: "不应覆盖新的正式记录。" }),
    expectedRevision: created.data.revision,
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, "revision_conflict");
});

test("expectedRevision 必须是正整数", async () => {
  const service = new CompassService();
  const invalid = await service.run("upsertBaseline", {
    cwd: "/tmp/compass-validation",
    ...baselineInput(),
    expectedRevision: "1",
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, "invalid_input");
});
