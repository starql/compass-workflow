import assert from "node:assert/strict";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import {
  baselineInput,
  createFixture,
  listProjectFiles,
  relationInput,
  writeProjectFile,
} from "../compass-v1/helpers.mjs";

test("独立项目完成复核、刷新、修订、冲突、退役、历史和文档闭环", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ home: fixture.compassHome });
  const filesBefore = await listProjectFiles(fixture.projectRoot);

  const fact = await service.run("upsertBaseline", {
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  const relation = await service.run("upsertRelation", {
    cwd: fixture.projectRoot,
    ...relationInput(),
  });
  assert.equal(fact.ok && relation.ok, true);
  const initialDocument = await service.run("projectDocument", { cwd: fixture.projectRoot });
  assert.equal(initialDocument.ok, true);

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
  const item = queue.data.items.find((entry) => entry.recordId === fact.data.id);
  assert.ok(item);
  const refresh = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot,
    targetKind: item.kind,
    targetRecordId: item.recordId,
    action: "refresh-evidence",
    baseRevision: item.revision,
    baseFingerprint: item.baseFingerprint,
    proposal: { evidence: [{ path: "src/service.mjs" }] },
    reasoning: "事实仍成立，只刷新当前实现证据。",
    source: { type: "exploration", reference: "acceptance:refresh" },
  });
  assert.equal((await service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: refresh.data.candidate.id,
  })).ok, true);

  const factHistory = await service.run("recordHistory", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    recordId: fact.data.id,
  });
  const reviseA = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    targetRecordId: fact.data.id,
    action: "revise-record",
    baseRevision: factHistory.data.currentRevision,
    baseFingerprint: factHistory.data.currentFingerprint,
    proposal: {
      title: "认证服务校验访问令牌",
      content: "认证服务仅校验访问令牌。",
      scope: fact.data.scope,
      evidence: [{ path: "src/service.mjs" }],
    },
    reasoning: "当前实现已经收窄到访问令牌。",
    source: { type: "exploration", reference: "acceptance:revise-a" },
  });
  const reviseB = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    targetRecordId: fact.data.id,
    action: "revise-record",
    baseRevision: factHistory.data.currentRevision,
    baseFingerprint: factHistory.data.currentFingerprint,
    proposal: {
      title: "认证服务校验调用方凭据",
      content: "认证服务校验调用方凭据。",
      scope: fact.data.scope,
      evidence: [{ path: "src/service.mjs" }],
    },
    reasoning: "并发候选用于冲突验收。",
    source: { type: "exploration", reference: "acceptance:revise-b" },
  });
  assert.equal((await service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: reviseA.data.candidate.id,
  })).ok, true);
  const conflict = await service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: reviseB.data.candidate.id,
  });
  assert.equal(conflict.error.code, "revision_conflict");

  const relationHistory = await service.run("recordHistory", {
    cwd: fixture.projectRoot,
    targetKind: "relation",
    recordId: relation.data.id,
  });
  const retire = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot,
    targetKind: "relation",
    targetRecordId: relation.data.id,
    action: "retire-record",
    baseRevision: relationHistory.data.currentRevision,
    baseFingerprint: relationHistory.data.currentFingerprint,
    proposal: {},
    reasoning: "该调用关系不再作为当前关系。",
    source: { type: "verification", reference: "acceptance:retire" },
  });
  const retired = await service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: retire.data.candidate.id,
  });
  assert.equal(retired.data.currentHead.lifecycle, "superseded");

  const finalHistory = await service.run("recordHistory", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    recordId: fact.data.id,
  });
  assert.deepEqual(finalHistory.data.revisions.map((entry) => entry.revision), [3, 2, 1]);
  const document = await service.run("projectDocument", {
    cwd: fixture.projectRoot,
    module: "auth",
  });
  assert.ok(document.data.markdown.includes("认证服务仅校验访问令牌"));
  assert.equal(document.data.markdown.includes("登录入口通过 authenticate 调用认证服务"), false);
  assert.deepEqual(await listProjectFiles(fixture.projectRoot), filesBefore);
});
