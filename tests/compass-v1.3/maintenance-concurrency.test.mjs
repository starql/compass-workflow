import assert from "node:assert/strict";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { baselineInput, createFixture } from "../compass-v1/helpers.mjs";

test("同一基础版本只有第一个维护候选能确认", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ home: fixture.compassHome });
  const created = await service.run("upsertBaseline", {
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  const history = await service.run("recordHistory", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    recordId: created.data.id,
  });
  const common = {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    targetRecordId: created.data.id,
    action: "revise-record",
    baseRevision: history.data.currentRevision,
    baseFingerprint: history.data.currentFingerprint,
    reasoning: "并发维护测试。",
    source: { type: "exploration", reference: "task:concurrency" },
  };
  const first = await service.run("proposeRecordMaintenance", {
    ...common,
    proposal: {
      title: "认证服务校验访问令牌",
      content: "认证服务校验访问令牌。",
      scope: created.data.scope,
      evidence: [{ path: "src/service.mjs" }],
    },
  });
  const second = await service.run("proposeRecordMaintenance", {
    ...common,
    proposal: {
      title: "认证服务校验调用方令牌",
      content: "认证服务校验调用方提供的令牌。",
      scope: created.data.scope,
      evidence: [{ path: "src/service.mjs" }],
    },
  });
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.notEqual(first.data.candidate.id, second.data.candidate.id);
  assert.equal((await service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: first.data.candidate.id,
  })).ok, true);
  const conflict = await service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: second.data.candidate.id,
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, "revision_conflict");
});
