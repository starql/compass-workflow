import assert from "node:assert/strict";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { baselineInput, createFixture, writeProjectFile } from "../compass-v1/helpers.mjs";

async function candidateFor(t) {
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
  const proposed = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    targetRecordId: created.data.id,
    action: "revise-record",
    baseRevision: history.data.currentRevision,
    baseFingerprint: history.data.currentFingerprint,
    proposal: {
      title: "认证服务校验访问令牌",
      content: "认证服务校验访问令牌。",
      scope: created.data.scope,
      evidence: [{ path: "src/service.mjs" }],
    },
    reasoning: "验证中断恢复。",
    source: { type: "verification", reference: "task:fault" },
  });
  assert.equal(proposed.ok, true, JSON.stringify(proposed));
  return { ...fixture, service, record: created.data, candidate: proposed.data.candidate };
}

test("snapshot 后中断可用原 snapshot 恢复，不生成第二个 revision", async (t) => {
  const fixture = await candidateFor(t);
  const failing = new CompassService({
    home: fixture.compassHome,
    faultInjection: {
      afterSnapshot() {
        throw new Error("fault-after-snapshot");
      },
    },
  });
  const failed = await failing.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: fixture.candidate.id,
  });
  assert.equal(failed.ok, false);
  const recovered = await fixture.service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: fixture.candidate.id,
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.data.appliedRevision, 2);
  assert.deepEqual(recovered.data.history.revisions.map((item) => item.revision), [2, 1]);
});

test("head 后结算中断可重放副作用并完成 candidate 结算", async (t) => {
  const fixture = await candidateFor(t);
  const failing = new CompassService({
    home: fixture.compassHome,
    faultInjection: {
      beforeCandidateSettlement() {
        throw new Error("fault-before-settlement");
      },
    },
  });
  assert.equal((await failing.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: fixture.candidate.id,
  })).ok, false);
  const recovered = await fixture.service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: fixture.candidate.id,
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.data.currentHead.revision, 2);
  const repeated = await fixture.service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: fixture.candidate.id,
  });
  assert.equal(repeated.ok, true);
  assert.equal(repeated.data.appliedRevision, 2);
});

test("已应用候选成为历史祖先后仍结算 confirmed", async (t) => {
  const fixture = await candidateFor(t);
  const failing = new CompassService({
    home: fixture.compassHome,
    faultInjection: {
      beforeCandidateSettlement() {
        throw new Error("fault-before-settlement");
      },
    },
  });
  assert.equal((await failing.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: fixture.candidate.id,
  })).ok, false);
  const direct = await fixture.service.run("upsertBaseline", {
    cwd: fixture.projectRoot,
    id: fixture.record.id,
    expectedRevision: 2,
    ...baselineInput({
      title: "认证服务校验访问令牌并记录结果",
      content: "认证服务校验访问令牌并记录校验结果。",
    }),
  });
  assert.equal(direct.ok, true);
  assert.equal(direct.data.revision, 3);
  const recovered = await fixture.service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: fixture.candidate.id,
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.data.appliedRevision, 2);
  assert.equal(recovered.data.currentRevision, 3);
});

test("无法继续应用的孤立 snapshot 不阻塞新候选跳号确认", async (t) => {
  const fixture = await candidateFor(t);
  const failing = new CompassService({
    home: fixture.compassHome,
    faultInjection: {
      afterSnapshot() {
        throw new Error("fault-after-snapshot");
      },
    },
  });
  assert.equal((await failing.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: fixture.candidate.id,
  })).ok, false);
  await writeProjectFile(
    fixture.projectRoot,
    "src/service.mjs",
    "export function authenticate(credentials) { return credentials?.accessToken === true; }\n",
  );
  const staleRetry = await fixture.service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: fixture.candidate.id,
  });
  assert.equal(staleRetry.ok, false);
  assert.equal((await fixture.service.run("rejectRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: fixture.candidate.id,
  })).ok, true);
  const history = await fixture.service.run("recordHistory", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    recordId: fixture.record.id,
  });
  const replacement = await fixture.service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    targetRecordId: fixture.record.id,
    action: "revise-record",
    baseRevision: history.data.currentRevision,
    baseFingerprint: history.data.currentFingerprint,
    proposal: {
      title: "认证服务校验访问令牌",
      content: "认证服务只接受访问令牌。",
      scope: fixture.record.scope,
      evidence: [{ path: "src/service.mjs" }],
    },
    reasoning: "基于最新证据重新提议。",
    source: { type: "exploration", reference: "task:replacement" },
  });
  const confirmed = await fixture.service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: replacement.data.candidate.id,
  });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.data.appliedRevision, 3);
  assert.equal(confirmed.data.history.orphanCount, 1);
});
