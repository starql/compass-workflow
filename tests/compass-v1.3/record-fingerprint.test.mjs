import assert from "node:assert/strict";
import test from "node:test";
import { recordMutationFingerprint, recordMutationProjection } from "../../plugins/compass-workflow/core/record-fingerprint.mjs";
import { validateRecord } from "../../plugins/compass-workflow/core/record-schema.mjs";

function record(overrides = {}) {
  return {
    schemaVersion: 1,
    id: "base_auth",
    projectId: "project_auth",
    kind: "baseline-fact",
    title: "认证服务校验令牌",
    content: "认证服务负责校验登录令牌。",
    scope: { modules: ["auth", "auth"], paths: ["src/auth.mjs"] },
    authority: "evidence-supported",
    lifecycle: "needs-review",
    revision: 3,
    evidence: [{ path: "src/auth.mjs", line: 12, note: "校验入口", fileHash: "sha256:old", gitCommit: "abc", dirty: true }],
    verification: {
      status: "stale",
      reason: "FileHashChanged",
      message: "内容变化",
      requiresReconfirmation: true,
      verifiedAt: "2026-07-31T00:00:00.000Z",
      lastTransitionAt: "2026-07-31T00:00:00.000Z",
      issues: [{ type: "content-changed", path: "src/auth.mjs" }],
    },
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-31T00:00:00.000Z",
    provenance: [{ type: "exploration", capturedAt: "2026-07-31T00:00:00.000Z" }],
    ...overrides,
  };
}

test("mutation fingerprint 对字段、数组和非条件元数据保持稳定", () => {
  const first = record();
  const reordered = record({
    scope: { paths: ["src/auth.mjs"], modules: ["auth"] },
    evidence: [{ dirty: false, fileHash: "sha256:old", note: "校验入口", line: 12, path: "src/auth.mjs", gitCommit: "def" }],
    verification: {
      issues: [{ path: "src/auth.mjs", type: "content-changed" }],
      requiresReconfirmation: true,
      message: "不同文案不应影响条件确认",
      reason: "FileHashChanged",
      status: "stale",
      verifiedAt: "2026-08-01T00:00:00.000Z",
      lastTransitionAt: "2026-08-01T00:00:00.000Z",
    },
    createdAt: "2020-01-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
  });

  assert.equal(recordMutationFingerprint(first), recordMutationFingerprint(reordered));
  assert.deepEqual(recordMutationProjection(first).scope.modules, ["auth"]);
});

test("mutation fingerprint 覆盖正式内容、证据、生命周期、revision 与关系结构", () => {
  const first = record();
  const changed = [
    record({ content: "认证服务还负责刷新令牌。" }),
    record({ scope: { modules: ["auth"], paths: ["src/other.mjs"] } }),
    record({ evidence: [{ ...first.evidence[0], fileHash: "sha256:new" }] }),
    record({ lifecycle: "active" }),
    record({ revision: 4 }),
  ];
  for (const item of changed) {
    assert.notEqual(recordMutationFingerprint(first), recordMutationFingerprint(item));
  }

  const relation = record({
    kind: "relation",
    id: "rel_auth",
    relationType: "calls",
    from: { key: "entry", label: "入口", module: "auth" },
    to: { key: "service", label: "服务", module: "auth" },
  });
  assert.notEqual(
    recordMutationFingerprint(relation),
    recordMutationFingerprint({ ...relation, to: { ...relation.to, key: "other" } }),
  );
});

test("history 标记兼容且保持严格校验", () => {
  const valid = {
    ...record(),
    evidence: [],
    provenance: [],
    supersedes: [],
    sensitivity: "normal",
    history: { managed: true, complete: false, earliestAvailableRevision: 3 },
  };
  assert.equal(validateRecord(valid), valid);
  assert.throws(
    () => validateRecord({ ...valid, history: { managed: false, complete: false, earliestAvailableRevision: 3 } }),
    (error) => error?.code === "invalid_input",
  );
});
