import assert from "node:assert/strict";
import test from "node:test";
import { CompassError } from "../../plugins/compass-workflow/core/errors.mjs";
import {
  buildReviewQueue,
  REVIEW_MAX_CHARS,
} from "../../plugins/compass-workflow/core/review-queue.mjs";
import { recordMutationFingerprint } from "../../plugins/compass-workflow/core/record-fingerprint.mjs";

function record(id, overrides = {}) {
  return {
    schemaVersion: 1,
    id,
    projectId: "prj_0123456789abcdef0123",
    kind: "baseline-fact",
    title: `${id} 认证职责`,
    content: `${id} 负责认证流程。`,
    scope: { modules: ["auth"], paths: [`src/${id}.mjs`] },
    authority: "evidence-supported",
    lifecycle: "needs-review",
    revision: 2,
    evidence: [{ path: `src/${id}.mjs`, fileHash: "sha256:before" }],
    verification: { status: "stale", reason: "FileHashChanged", issues: [] },
    updatedAt: "2026-07-31T00:00:00.000Z",
    ...overrides,
  };
}

test("复核队列只保留正式 needs-review，支持相关性、模块和依赖提示", () => {
  const auth = record("base_auth", { title: "认证服务校验令牌" });
  const billing = record("base_billing", {
    title: "计费服务处理账单",
    content: "billing 服务处理账单。",
    scope: { modules: ["billing"], paths: ["src/billing.mjs"] },
    updatedAt: "2026-07-30T00:00:00.000Z",
  });
  const ordinaryCandidate = record("base_candidate", {
    candidate: { proposedAction: "mark-conflict" },
  });
  const active = record("base_active", { lifecycle: "active" });
  const result = buildReviewQueue({
    records: [billing, ordinaryCandidate, active, auth],
    query: "认证",
    module: "auth",
    dependencies: { "record:base_auth": ["overview", "module:mod_auth", "overview"] },
    candidates: [
      { id: "maint_b", targetRecordId: "base_auth", status: "candidate" },
      { id: "maint_a", targetRecordId: "base_auth", status: "candidate" },
      { id: "maint_done", targetRecordId: "base_auth", status: "confirmed" },
    ],
  });

  assert.equal(result.reviewed, 4);
  assert.equal(result.matched, 1);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.items.map((item) => item.recordId), ["base_auth"]);
  assert.deepEqual(result.items[0].affectedSectionIds, ["module:mod_auth", "overview"]);
  assert.deepEqual(result.items[0].existingCandidateIds, ["maint_a", "maint_b"]);
  assert.equal(result.items[0].baseFingerprint, recordMutationFingerprint(auth));
  assert.equal("updatedAt" in result.items[0], false);
});

test("复核队列按相关性和稳定次序分页，cursor 不可跨过滤条件复用", () => {
  const records = [
    record("base_b", { updatedAt: "2026-07-31T00:00:00.000Z" }),
    record("base_a", { updatedAt: "2026-07-31T00:00:00.000Z" }),
    record("base_old", { updatedAt: "2026-07-30T00:00:00.000Z" }),
  ];
  const first = buildReviewQueue({ records, query: "auth", limit: 2 });
  assert.deepEqual(first.items.map((item) => item.recordId), ["base_a", "base_b"]);
  assert.equal(first.truncatedReason, "limit");
  assert.ok(first.nextCursor);

  const second = buildReviewQueue({ records, query: "auth", limit: 2, cursor: first.nextCursor });
  assert.deepEqual(second.items.map((item) => item.recordId), ["base_old"]);
  assert.equal(second.nextCursor, null);
  assert.throws(
    () => buildReviewQueue({ records, query: "billing", cursor: first.nextCursor }),
    (error) => error instanceof CompassError && error.code === "invalid_input",
  );
});

test("复核队列执行字符预算和 limit 输入校验", () => {
  const long = "认证".repeat(Math.ceil(REVIEW_MAX_CHARS / 3));
  const result = buildReviewQueue({
    records: [
      record("base_first", { content: long, updatedAt: "2026-07-31T00:00:00.000Z" }),
      record("base_second", { content: long, updatedAt: "2026-07-30T00:00:00.000Z" }),
    ],
  });
  assert.equal(result.items.length, 1);
  assert.equal(result.truncatedReason, "character_budget");
  assert.ok(result.nextCursor);
  for (const limit of [0, 51, 1.5, "2"]) {
    assert.throws(
      () => buildReviewQueue({ records: [], limit }),
      (error) => error instanceof CompassError && error.code === "invalid_input",
    );
  }
});
