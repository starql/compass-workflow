import assert from "node:assert/strict";
import test from "node:test";
import { planCandidate } from "../../plugins/compass-workflow/core/candidates.mjs";

const projectId = "project_candidate_planner";

function proposal(overrides = {}) {
  return {
    targetKind: "experience",
    eventType: "user-correction",
    title: "认证模块禁止隐式刷新令牌",
    content: "认证模块只接受调用方显式提供的令牌，不执行隐式刷新。",
    scope: {
      modules: ["auth"],
      paths: ["src/auth.mjs"],
    },
    evidence: [],
    source: {
      type: "user-statement",
      reference: "task-correction-1",
    },
    value: {
      futureUseful: true,
      hardToRecompute: true,
      specific: true,
      scoped: true,
    },
    ...overrides,
  };
}

function record(overrides = {}) {
  return {
    id: "mem_existing",
    projectId,
    kind: "experience",
    title: "认证模块禁止隐式刷新令牌",
    content: "认证模块只接受调用方显式提供的令牌，不执行隐式刷新。",
    scope: {
      modules: ["auth"],
      paths: ["src/auth.mjs"],
    },
    authority: "ai-inferred",
    lifecycle: "candidate",
    evidence: [],
    provenance: [
      {
        type: "user-statement",
        reference: "task-correction-0",
      },
    ],
    candidate: {
      targetKind: "experience",
      eventType: "user-correction",
      proposedAction: "create-candidate",
      value: proposal().value,
      source: {
        type: "user-statement",
        reference: "task-correction-0",
      },
    },
    ...overrides,
  };
}

test("新知识生成 create-candidate 草稿并给出稳定原因", () => {
  const result = planCandidate(projectId, proposal(), []);

  assert.equal(result.action, "create-candidate");
  assert.equal(result.reasonCode, "new-knowledge");
  assert.deepEqual(result.matchedRecordIds, []);
  assert.equal(result.draft.kind, "experience");
  assert.equal(result.draft.authority, "ai-inferred");
  assert.equal(result.draft.lifecycle, "candidate");
  assert.equal(result.draft.candidate.proposedAction, "create-candidate");
  assert.deepEqual(result.draft.provenance, [
    {
      type: "user-statement",
      reference: "task-correction-1",
    },
  ]);
});

test("完全重复的候选合并范围、证据和来源而不创建第二条记录", () => {
  const existing = record({
    evidence: [{ path: "src/auth.mjs", note: "旧探查" }],
  });
  const result = planCandidate(projectId, proposal({
    scope: {
      modules: ["auth", "gateway"],
      paths: ["src/auth.mjs", "src/gateway.mjs"],
    },
    evidence: [
      { path: "src/auth.mjs", note: "新探查" },
      { path: "src/gateway.mjs" },
    ],
  }), [existing]);

  assert.equal(result.action, "merge-candidate");
  assert.equal(result.reasonCode, "equivalent-candidate");
  assert.deepEqual(result.matchedRecordIds, [existing.id]);
  assert.equal(result.draft.id, existing.id);
  assert.deepEqual(result.draft.scope, {
    modules: ["auth", "gateway"],
    paths: ["src/auth.mjs", "src/gateway.mjs"],
  });
  assert.deepEqual(result.draft.evidence, [
    { path: "src/auth.mjs", note: "新探查" },
    { path: "src/gateway.mjs" },
  ]);
  assert.deepEqual(result.draft.provenance, [
    {
      type: "user-statement",
      reference: "task-correction-0",
    },
    {
      type: "user-statement",
      reference: "task-correction-1",
    },
  ]);
  assert.equal(result.draft.candidate.proposedAction, "merge-candidate");
});

test("与 active 记录完全重复时返回 noop", () => {
  const existing = record({
    authority: "user-confirmed",
    lifecycle: "active",
    candidate: undefined,
  });
  const result = planCandidate(projectId, proposal(), [existing]);

  assert.equal(result.action, "noop");
  assert.equal(result.reasonCode, "already-active");
  assert.deepEqual(result.matchedRecordIds, [existing.id]);
  assert.equal(result.draft, null);
});

test("不会把待复核的正式记录降级合并为 AI 候选", () => {
  const existing = record({
    authority: "evidence-supported",
    lifecycle: "needs-review",
    candidate: undefined,
  });
  const result = planCandidate(projectId, proposal(), [existing]);

  assert.equal(result.action, "noop");
  assert.equal(result.reasonCode, "already-needs-review");
  assert.deepEqual(result.matchedRecordIds, [existing.id]);
  assert.equal(result.draft, null);
});

test("同主题不同内容保留新候选并标记冲突", () => {
  const existing = record({
    authority: "user-confirmed",
    lifecycle: "active",
    content: "认证模块允许在令牌过期时自动刷新。",
    candidate: undefined,
  });
  const result = planCandidate(projectId, proposal(), [existing]);

  assert.equal(result.action, "mark-conflict");
  assert.equal(result.reasonCode, "topic-conflict");
  assert.deepEqual(result.matchedRecordIds, [existing.id]);
  assert.equal(result.draft.lifecycle, "needs-review");
  assert.equal(result.draft.candidate.proposedAction, "mark-conflict");
});

test("关系使用类型和端点作为主题键", () => {
  const existing = record({
    id: "rel_existing",
    kind: "relation",
    title: "旧的调用关系",
    content: "入口直接调用旧认证服务。",
    authority: "evidence-supported",
    lifecycle: "active",
    candidate: undefined,
    relationType: "calls",
    from: { key: "entry", label: "入口" },
    to: { key: "auth-service", label: "认证服务" },
  });
  const result = planCandidate(projectId, proposal({
    targetKind: "relation",
    eventType: "verified-relation",
    title: "新的调用关系",
    content: "入口通过网关调用认证服务。",
    source: {
      type: "exploration",
      reference: "task-exploration-1",
    },
    relationType: "calls",
    from: { key: "entry", label: "入口" },
    to: { key: "auth-service", label: "认证服务" },
  }), [existing]);

  assert.equal(result.action, "mark-conflict");
  assert.deepEqual(result.matchedRecordIds, [existing.id]);
  assert.equal(result.draft.kind, "relation");
  assert.equal(result.draft.relationType, "calls");
});

test("价值不足或范围不明确时返回可解释 noop", () => {
  const lowValue = planCandidate(projectId, proposal({
    value: {
      ...proposal().value,
      futureUseful: false,
    },
  }), []);
  assert.equal(lowValue.action, "noop");
  assert.equal(lowValue.reasonCode, "value-gate-not-met");

  const unclearScope = planCandidate(projectId, proposal({ scope: undefined }), []);
  assert.equal(unclearScope.action, "noop");
  assert.equal(unclearScope.reasonCode, "scope-unclear");
});

test("规划器拒绝非法枚举、关系缺项和敏感内容", () => {
  const invalidInputs = [
    proposal({ targetKind: "task-plan" }),
    proposal({ eventType: "ordinary-progress" }),
    proposal({ projectId: "another-project" }),
    proposal({ evidence: [{}] }),
    proposal({
      relationType: "calls",
      from: { key: "entry", label: "入口" },
      to: { key: "service", label: "服务" },
    }),
    proposal({
      source: {
        type: "chat-log",
        reference: "current-task",
      },
    }),
    proposal({
      targetKind: "relation",
      eventType: "verified-relation",
    }),
  ];

  for (const input of invalidInputs) {
    assert.throws(
      () => planCandidate(projectId, input, []),
      (error) => error?.code === "invalid_input",
    );
  }

  assert.throws(
    () => planCandidate(projectId, proposal({
      content: "Authorization: Bearer secret-value",
    }), []),
    (error) => error?.code === "sensitive_content",
  );
});

test("不同项目或不同认知类型的记录不参与查重和冲突", () => {
  const result = planCandidate(projectId, proposal(), [
    record({ projectId: "another-project" }),
    record({ kind: "baseline-fact" }),
  ]);

  assert.equal(result.action, "create-candidate");
  assert.deepEqual(result.matchedRecordIds, []);
});
