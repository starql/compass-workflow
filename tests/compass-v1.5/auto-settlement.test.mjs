import assert from "node:assert/strict";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { classifyCandidateSettlement } from "../../plugins/compass-workflow/core/candidates.mjs";
import { createFixture } from "../compass-v1/helpers.mjs";

const value = {
  futureUseful: true,
  hardToRecompute: true,
  specific: true,
  scoped: true,
};

function experience(overrides = {}) {
  return {
    targetKind: "experience",
    eventType: "decision",
    title: "接口变更必须更新对接文档",
    content: "修改外部接口时必须同步更新对接文档，并醒目标注新增内容。",
    scope: { modules: ["api"], paths: ["docs"] },
    evidence: [],
    source: { type: "user-statement", reference: "current-task" },
    value,
    ...overrides,
  };
}

test("分级函数只放行明确用户经验和有证据的已验证记录", () => {
  assert.deepEqual(classifyCandidateSettlement(experience()), {
    mode: "automatic",
    reasonCode: "explicit-user-statement",
  });
  assert.deepEqual(classifyCandidateSettlement(experience({
    eventType: "root-cause",
    source: { type: "exploration", reference: "current-task" },
  })), {
    mode: "review",
    reasonCode: "insufficient-trust",
  });
  assert.deepEqual(classifyCandidateSettlement({
    targetKind: "baseline-fact",
    eventType: "verified-fact",
    evidence: [{ path: "src/service.mjs" }],
  }), {
    mode: "automatic",
    reasonCode: "verified-evidence",
  });
  assert.deepEqual(classifyCandidateSettlement({
    targetKind: "baseline-fact",
    eventType: "root-cause",
    evidence: [{ path: "src/service.mjs" }],
  }, {
    kind: "baseline-fact",
    evidence: [{ path: "src/service.mjs" }],
    verification: { status: "verified", requiresReconfirmation: false },
  }), {
    mode: "automatic",
    reasonCode: "verified-evidence",
  });
  assert.deepEqual(classifyCandidateSettlement({
    targetKind: "baseline-fact",
    eventType: "verified-fact",
    evidence: [{ path: "src/service.mjs" }],
  }, {
    kind: "baseline-fact",
    evidence: [{ path: "src/service.mjs" }],
    verification: { status: "unverified", requiresReconfirmation: true },
  }), {
    mode: "review",
    reasonCode: "insufficient-trust",
  });
});

test("明确用户决定自动成为正式经验且不遗留候选", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });

  const result = await service.proposeKnowledge({ cwd: fixture.projectRoot, ...experience() });

  assert.equal(result.record.authority, "user-confirmed");
  assert.equal(result.record.lifecycle, "active");
  assert.equal("candidate" in result.record, false);
  assert.deepEqual(result.settlement, {
    mode: "automatic",
    status: "active",
    reasonCode: "explicit-user-statement",
  });
  assert.deepEqual(await service.listCandidates({ cwd: fixture.projectRoot }), []);
});

test("探索性经验仍进入例外队列", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });

  const result = await service.proposeKnowledge({
    cwd: fixture.projectRoot,
    ...experience({
      eventType: "root-cause",
      title: "认证失败可能来自缓存",
      content: "当前探查认为认证失败可能由缓存状态导致。",
      source: { type: "exploration", reference: "current-task" },
    }),
  });

  assert.equal(result.record.lifecycle, "candidate");
  assert.deepEqual(result.settlement, {
    mode: "review",
    status: "review-required",
    reasonCode: "insufficient-trust",
  });
});

test("有证据事实自动生效并记录自动沉淀 revision", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });

  const result = await service.proposeKnowledge({
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    eventType: "verified-fact",
    title: "认证服务负责校验令牌",
    content: "认证服务在请求入口校验令牌。",
    scope: { modules: ["auth"], paths: ["src/service.mjs"] },
    evidence: [{ path: "src/service.mjs" }],
    source: { type: "exploration", reference: "current-task" },
    value,
  });
  const history = await service.recordHistory({
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    recordId: result.record.id,
  });

  assert.equal(result.record.authority, "evidence-supported");
  assert.equal(result.record.lifecycle, "active");
  assert.equal(history.revisions[0].action, "auto-settle-candidate");
});

test("有证据的技术根因不因 root-cause 事件标签降级为待确认", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });

  const result = await service.proposeKnowledge({
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    eventType: "root-cause",
    title: "公屏消息被类型白名单过滤",
    content: "公屏消息类型未进入用户可见白名单，因此客户端会过滤该消息。",
    scope: { modules: ["message"], paths: ["src/service.mjs"] },
    evidence: [{ path: "src/service.mjs", note: "白名单未包含目标消息类型" }],
    source: { type: "exploration", reference: "current-task" },
    value,
  });

  assert.equal(result.record.authority, "evidence-supported");
  assert.equal(result.record.lifecycle, "active");
  assert.equal("candidate" in result.record, false);
  assert.deepEqual(result.settlement, {
    mode: "automatic",
    status: "active",
    reasonCode: "verified-evidence",
  });
  assert.deepEqual(await service.listCandidates({ cwd: fixture.projectRoot }), []);
});

test("旧技术候选补齐并验证证据后自动合并生效", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const proposal = {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    eventType: "root-cause",
    title: "公屏消息被类型白名单过滤",
    content: "公屏消息类型未进入用户可见白名单，因此客户端会过滤该消息。",
    scope: { modules: ["message"], paths: ["src/service.mjs"] },
    evidence: [],
    source: { type: "exploration", reference: "current-task" },
    value,
  };

  const candidate = await service.proposeKnowledge(proposal);
  const settled = await service.proposeKnowledge({
    ...proposal,
    evidence: [{ path: "src/service.mjs", note: "白名单未包含目标消息类型" }],
  });

  assert.equal(candidate.record.lifecycle, "candidate");
  assert.equal(settled.action, "merge-candidate");
  assert.equal(settled.record.id, candidate.record.id);
  assert.equal(settled.record.authority, "evidence-supported");
  assert.equal(settled.record.lifecycle, "active");
  assert.deepEqual(settled.settlement, {
    mode: "automatic",
    status: "active",
    reasonCode: "verified-evidence",
  });
});

test("与正式经验冲突时保留例外候选", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  await service.remember({
    cwd: fixture.projectRoot,
    title: "接口变更必须更新对接文档",
    content: "接口变更不需要更新任何对接文档。",
    scope: { modules: ["api"], paths: ["docs"] },
  });

  const result = await service.proposeKnowledge({ cwd: fixture.projectRoot, ...experience() });

  assert.equal(result.action, "mark-conflict");
  assert.equal(result.record.lifecycle, "needs-review");
  assert.deepEqual(result.settlement, {
    mode: "review",
    status: "review-required",
    reasonCode: "conflict",
  });
});
