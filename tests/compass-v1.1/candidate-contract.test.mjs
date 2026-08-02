import assert from "node:assert/strict";
import test from "node:test";
import {
  CANDIDATE_ACTIONS,
  CANDIDATE_EVENT_TYPES,
  CANDIDATE_SOURCE_TYPES,
  CANDIDATE_TARGET_KINDS,
  SCHEMA_VERSION,
} from "../../plugins/compass-workflow/core/constants.mjs";
import { assertSafeContent } from "../../plugins/compass-workflow/core/privacy.mjs";
import { validateRecord } from "../../plugins/compass-workflow/core/record-schema.mjs";

function baseRecord(overrides = {}) {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: "mem_candidate_contract",
    projectId: "project_contract",
    kind: "experience",
    title: "认证模块使用显式令牌校验",
    content: "认证模块要求调用方显式传入令牌。",
    scope: {
      modules: ["auth"],
      paths: ["src/auth.mjs"],
    },
    authority: "ai-inferred",
    lifecycle: "candidate",
    evidence: [],
    provenance: [],
    verification: {
      status: "unverified",
      verifiedAt: null,
      issues: [],
    },
    sensitivity: "normal",
    revision: 1,
    supersedes: [],
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
    ...overrides,
  };
}

function candidateMetadata(overrides = {}) {
  return {
    targetKind: "experience",
    eventType: "user-correction",
    proposedAction: "create-candidate",
    value: {
      futureUseful: true,
      hardToRecompute: true,
      specific: true,
      scoped: true,
    },
    source: {
      type: "user-statement",
      reference: "current-task",
    },
    ...overrides,
  };
}

test("候选枚举在 1.4 扩展场景类型", () => {
  assert.deepEqual(
    [...CANDIDATE_TARGET_KINDS],
    ["experience", "baseline-fact", "relation", "scenario"],
  );
  assert.deepEqual(
    [...CANDIDATE_EVENT_TYPES],
    [
      "user-correction",
      "decision",
      "constraint",
      "root-cause",
      "rejected-approach",
      "verified-fact",
      "verified-relation",
      "verified-scenario",
    ],
  );
  assert.deepEqual(
    [...CANDIDATE_ACTIONS],
    ["create-candidate", "merge-candidate", "mark-conflict", "noop"],
  );
  assert.deepEqual(
    [...CANDIDATE_SOURCE_TYPES],
    ["user-statement", "exploration", "code-change", "verification"],
  );
});

test("1.0 记录无需迁移即可继续通过验证", () => {
  const record = baseRecord({
    authority: "user-confirmed",
    lifecycle: "active",
  });
  assert.equal(validateRecord(record), record);
  assert.equal("candidate" in record, false);
});

test("候选元数据绑定记录类型、价值门槛和最小来源", () => {
  for (const targetKind of CANDIDATE_TARGET_KINDS) {
    const relationFields = targetKind === "relation"
      ? {
          relationType: "calls",
          from: { key: "entry", label: "入口" },
          to: { key: "service", label: "服务" },
        }
      : {};
    const scenarioFields = targetKind === "scenario" ? {
      participants: [{ participantId: "part_user", type: "actor", label: "用户" }],
      steps: [{ stepId: "step_call", position: 1, fromParticipantId: "part_user", toParticipantId: "part_user", messageType: "sync", label: "开始", evidence: [{ path: "src/service.mjs" }] }],
    } : {};
    const record = baseRecord({
      id: `candidate_${targetKind.replaceAll("-", "_")}`,
      kind: targetKind,
      candidate: candidateMetadata({ targetKind }),
      ...relationFields,
      ...scenarioFields,
    });
    assert.equal(validateRecord(record), record);
  }
});

test("非法候选枚举、跨类型绑定和未知来源字段会被拒绝", () => {
  const invalidCandidates = [
    candidateMetadata({ eventType: "ordinary-progress" }),
    candidateMetadata({ proposedAction: "delete-active" }),
    candidateMetadata({ proposedAction: "noop" }),
    candidateMetadata({ targetKind: "relation" }),
    candidateMetadata({
      source: {
        type: "user-statement",
        reference: "current-task",
        projectId: "another-project",
      },
    }),
  ];

  for (const candidate of invalidCandidates) {
    assert.throws(
      () => validateRecord(baseRecord({ candidate })),
      (error) => error?.code === "invalid_input",
    );
  }
});

test("只有通过全部价值门槛的 AI 候选才能持久化", () => {
  const invalidValues = [
    { futureUseful: false, hardToRecompute: true, specific: true, scoped: true },
    { futureUseful: true, hardToRecompute: true, specific: true },
    { futureUseful: true, hardToRecompute: true, specific: true, scoped: "yes" },
  ];

  for (const value of invalidValues) {
    assert.throws(
      () => validateRecord(baseRecord({
        candidate: candidateMetadata({ value }),
      })),
      (error) => error?.code === "invalid_input",
    );
  }

  assert.throws(
    () => validateRecord(baseRecord({
      authority: "user-confirmed",
      lifecycle: "active",
      candidate: candidateMetadata(),
    })),
    (error) => error?.code === "invalid_input",
  );
});

test("候选元数据中的敏感凭据仍受现有隐私门禁保护", () => {
  assert.throws(
    () => assertSafeContent({
      candidate: candidateMetadata({
        source: {
          type: "verification",
          reference: "Authorization: Bearer secret-value",
        },
      }),
    }),
    (error) => error?.code === "sensitive_content",
  );
});
