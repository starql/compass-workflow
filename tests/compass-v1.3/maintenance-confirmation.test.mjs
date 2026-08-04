import assert from "node:assert/strict";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import {
  baselineInput,
  createFixture,
  relationInput,
  writeProjectFile,
} from "../compass-v1/helpers.mjs";

async function staleBaseline(t) {
  const fixture = await createFixture(t);
  const service = new CompassService({ home: fixture.compassHome });
  const created = await service.run("upsertBaseline", {
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  assert.equal(created.ok, true);
  await writeProjectFile(
    fixture.projectRoot,
    "src/service.mjs",
    "export function authenticate(credentials) { return credentials?.accessToken === true; }\n",
  );
  const queue = await service.run("getReviewQueue", {
    cwd: fixture.projectRoot,
    query: "认证",
  });
  assert.equal(queue.ok, true);
  assert.equal(queue.data.items.length, 1);
  return { ...fixture, service, record: created.data, item: queue.data.items[0] };
}

test("refresh 将 needs-review 恢复为 active 并保留历史", async (t) => {
  const { service, projectRoot, item } = await staleBaseline(t);
  const proposed = await service.run("proposeRecordMaintenance", {
    cwd: projectRoot,
    targetKind: item.kind,
    targetRecordId: item.recordId,
    action: "refresh-evidence",
    baseRevision: item.revision,
    baseFingerprint: item.baseFingerprint,
    proposal: { evidence: [{ path: "src/service.mjs" }] },
    reasoning: "实现语义仍然是认证校验，只需刷新证据。",
    source: { type: "exploration", reference: "task:refresh" },
  });
  assert.equal(proposed.ok, true, JSON.stringify(proposed));
  const confirmed = await service.run("confirmRecordMaintenance", {
    cwd: projectRoot,
    id: proposed.data.candidate.id,
  });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.data.currentHead.lifecycle, "active");
  assert.equal(confirmed.data.appliedRevision, 2);
  assert.deepEqual(confirmed.data.history.revisions.map((item) => item.revision), [2, 1]);
  assert.ok(confirmed.data.affectedSectionIds.some((id) => id.startsWith("module:")));
});

test("active 记录可 revise，再通过 retire 进入 superseded", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ home: fixture.compassHome });
  const created = await service.run("upsertRelation", {
    cwd: fixture.projectRoot,
    ...relationInput(),
  });
  assert.equal(created.ok, true);
  const history = await service.run("recordHistory", {
    cwd: fixture.projectRoot,
    targetKind: "relation",
    recordId: created.data.id,
  });
  const revisedCandidate = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot,
    targetKind: "relation",
    targetRecordId: created.data.id,
    action: "revise-record",
    baseRevision: history.data.currentRevision,
    baseFingerprint: history.data.currentFingerprint,
    proposal: {
      title: "登录入口调用访问令牌认证服务",
      content: "登录入口只把访问令牌交给认证服务。",
      scope: created.data.scope,
      evidence: [{ path: "src/entry.mjs" }],
      relationType: created.data.relationType,
      from: created.data.from,
      to: created.data.to,
    },
    reasoning: "关系语义需要更精确。",
    source: { type: "exploration", reference: "task:revise" },
  });
  assert.equal(revisedCandidate.ok, true, JSON.stringify(revisedCandidate));
  const revised = await service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: revisedCandidate.data.candidate.id,
  });
  assert.equal(revised.ok, true);
  assert.equal(revised.data.currentHead.content, "登录入口只把访问令牌交给认证服务。");

  const currentHistory = await service.run("recordHistory", {
    cwd: fixture.projectRoot,
    targetKind: "relation",
    recordId: created.data.id,
  });
  const retiredCandidate = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot,
    targetKind: "relation",
    targetRecordId: created.data.id,
    action: "retire-record",
    baseRevision: currentHistory.data.currentRevision,
    baseFingerprint: currentHistory.data.currentFingerprint,
    proposal: {},
    reasoning: "该关系已不再是当前项目事实。",
    source: { type: "verification", reference: "task:retire" },
  });
  const retired = await service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: retiredCandidate.data.candidate.id,
  });
  assert.equal(retired.ok, true);
  assert.equal(retired.data.currentHead.lifecycle, "superseded");
});

test("提议后证据变化会拒绝确认", async (t) => {
  const { service, projectRoot, item } = await staleBaseline(t);
  const proposed = await service.run("proposeRecordMaintenance", {
    cwd: projectRoot,
    targetKind: item.kind,
    targetRecordId: item.recordId,
    action: "refresh-evidence",
    baseRevision: item.revision,
    baseFingerprint: item.baseFingerprint,
    proposal: { evidence: [{ path: "src/service.mjs" }] },
    reasoning: "刷新证据。",
    source: { type: "verification", reference: "task:evidence-race" },
  });
  await writeProjectFile(projectRoot, "src/service.mjs", "export const authenticate = () => false;\n");
  const confirmed = await service.run("confirmRecordMaintenance", {
    cwd: projectRoot,
    id: proposed.data.candidate.id,
  });
  assert.equal(confirmed.ok, false);
  assert.equal(confirmed.error.code, "invalid_input");
});

test("有证据的技术根因自动转正并建立正式历史起点", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ home: fixture.compassHome });
  const proposed = await service.run("proposeKnowledge", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    eventType: "root-cause",
    title: "认证服务负责校验令牌",
    content: "认证服务负责校验登录令牌。",
    scope: { modules: ["auth"], paths: ["src/service.mjs"] },
    evidence: [{ path: "src/service.mjs" }],
    source: { type: "exploration", reference: "task:ordinary-candidate" },
    value: {
      futureUseful: true,
      hardToRecompute: true,
      specific: true,
      scoped: true,
    },
  });
  assert.equal(proposed.ok, true);
  assert.deepEqual(proposed.data.settlement, {
    mode: "automatic",
    status: "active",
    reasonCode: "verified-evidence",
  });
  assert.equal(proposed.data.record.authority, "evidence-supported");
  assert.equal(proposed.data.record.lifecycle, "active");
  assert.equal("candidate" in proposed.data.record, false);
  assert.deepEqual(proposed.data.record.history, {
    managed: true,
    complete: true,
    earliestAvailableRevision: proposed.data.record.revision,
  });
  const history = await service.run("recordHistory", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    recordId: proposed.data.record.id,
  });
  assert.deepEqual(history.data.revisions.map((item) => item.revision), [proposed.data.record.revision]);
  assert.equal(history.data.revisions[0].parentRevision, null);
  assert.equal(history.data.revisions[0].action, "auto-settle-candidate");
});
