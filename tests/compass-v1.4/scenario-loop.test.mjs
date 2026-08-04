import assert from "node:assert/strict";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { scenarioMermaid } from "../../plugins/compass-workflow/core/scenario-renderer.mjs";
import { createFixture } from "../compass-v1/helpers.mjs";

const value = { futureUseful: true, hardToRecompute: true, specific: true, scoped: true };

test("同 position 依 stepId 稳定排序，response 保持显式方向", () => {
  const record = { participants: [{ participantId: "part_b", type: "actor", label: "B" }, { participantId: "part_a", type: "module", moduleId: "mod_aaaaaaaaaaaaaaaa", label: "A" }], steps: [{ stepId: "step_z", position: 10, fromParticipantId: "part_a", toParticipantId: "part_b", messageType: "response", label: "z" }, { stepId: "step_a", position: 10, fromParticipantId: "part_b", toParticipantId: "part_a", messageType: "sync", label: "a" }] };
  const output = scenarioMermaid(record);
  assert.ok(output.indexOf("part_b->>part_a: a") < output.indexOf("part_a-->>part_b: z"));
});

test("场景自动沉淀、时序视图与关系失效形成最小闭环", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ home: fixture.compassHome });
  const module = await service.run("upsertProjectModule", { cwd: fixture.projectRoot, key: "auth", label: "认证" });
  const directInput = {
    cwd: fixture.projectRoot, targetKind: "scenario", eventType: "verified-scenario", title: "直接证据场景", content: "用户发起本地校验", scope: { modules: ["auth"], paths: ["src/service.mjs"] }, source: { type: "exploration", reference: "direct-a" }, value,
    participants: [{ participantKey: "user", type: "actor", label: "用户" }, { participantKey: "local", type: "external", label: "本地校验" }],
    steps: [{ position: 10, fromParticipantKey: "user", toParticipantKey: "local", messageType: "response", label: "返回校验结果", evidence: [{ path: "src/service.mjs" }] }],
  };
  const directCandidate = await service.run("proposeKnowledge", directInput);
  const mergedCandidate = await service.run("proposeKnowledge", { ...directInput, source: { type: "verification", reference: "direct-b" } });
  assert.equal(directCandidate.data.record.lifecycle, "active");
  assert.deepEqual(directCandidate.data.settlement, { mode: "automatic", status: "active", reasonCode: "verified-evidence" });
  assert.equal(mergedCandidate.data.action, "noop");
  assert.equal(mergedCandidate.data.record, null);
  const forged = await service.run("proposeKnowledge", { ...directInput, title: "伪造依赖", content: "不能伪造依赖快照", steps: [{ ...directInput.steps[0], relationId: "rel_fake", relationRevision: 1, relationFingerprint: "sha256:fake" }] });
  assert.equal(forged.ok, false);
  const emptyPath = await service.run("proposeKnowledge", { ...directInput, title: "空证据", content: "空证据不能通过", steps: [{ ...directInput.steps[0], evidence: [{}] }] });
  assert.equal(emptyPath.ok, false);
  const blankPath = await service.run("proposeKnowledge", { ...directInput, title: "空路径证据", content: "空路径证据不能通过", steps: [{ ...directInput.steps[0], evidence: [{ path: "" }] }] });
  assert.equal(blankPath.ok, false);
  assert.equal((await service.run("behaviorView", { cwd: fixture.projectRoot, id: directCandidate.data.record.id })).ok, true);
  const relation = await service.run("upsertRelation", {
    cwd: fixture.projectRoot, relationType: "calls", from: { label: "入口", module: "auth" }, to: { label: "认证", module: "auth" },
    evidence: [{ path: "src/service.mjs" }], title: "入口调用认证", content: "入口调用认证服务", scope: { modules: ["auth"], paths: ["src/service.mjs"] },
  });
  assert.equal(relation.ok, true);
  const proposal = await service.run("proposeKnowledge", {
    cwd: fixture.projectRoot, targetKind: "scenario", eventType: "verified-scenario", title: "登录认证", content: "用户经入口调用认证", scope: { modules: ["auth"], paths: ["src/service.mjs"] }, source: { type: "exploration", reference: "scenario-test" }, value,
    participants: [{ participantKey: "user", type: "actor", label: "用户" }, { participantKey: "auth", type: "module", moduleId: module.data.id, label: "认证" }],
    steps: [{ position: 10, fromParticipantKey: "user", toParticipantKey: "auth", messageType: "sync", label: "提交凭据", relationId: relation.data.id, evidence: [] }],
  });
  assert.equal(proposal.ok, true);
  assert.deepEqual(proposal.data.settlement, { mode: "automatic", status: "active", reasonCode: "verified-evidence" });
  const candidateView = await service.run("behaviorView", { cwd: fixture.projectRoot, id: proposal.data.record.id });
  assert.equal(candidateView.ok, true);
  const confirmed = await service.run("confirmCandidate", { cwd: fixture.projectRoot, id: proposal.data.record.id });
  assert.equal(confirmed.ok, true);
  const view = await service.run("behaviorView", { cwd: fixture.projectRoot, id: confirmed.data.id });
  assert.equal(view.ok, true);
  assert.ok(view.data.mermaid.includes("sequenceDiagram"));
  assert.ok(view.data.mermaid.includes("actor"));
  assert.match(view.data.markdown, /状态：当前 · 版本 1 · 已验证/);
  const readableSection = view.data.markdown.slice(0, view.data.markdown.indexOf("## 技术证据索引"));
  assert.match(readableSection, /已确认关系/);
  assert.doesNotMatch(readableSection, new RegExp(confirmed.data.steps[0].relationId));
  assert.match(view.data.markdown, new RegExp(`## 技术证据索引[\\s\\S]*${confirmed.data.steps[0].relationId}`));
  const activeHistory = await service.run("recordHistory", { cwd: fixture.projectRoot, targetKind: "scenario", recordId: confirmed.data.id });
  const emptyRevision = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot, targetKind: "scenario", targetRecordId: confirmed.data.id, action: "revise-record",
    baseRevision: activeHistory.data.currentRevision, baseFingerprint: activeHistory.data.currentFingerprint,
    proposal: { title: confirmed.data.title, content: confirmed.data.content, scope: confirmed.data.scope, participants: [], steps: [] },
    reasoning: "空场景不能成为正式修订。", source: { type: "verification", reference: "scenario-empty-revise" },
  });
  assert.equal(emptyRevision.ok, false);

  const initialDocument = await service.run("projectDocument", { cwd: fixture.projectRoot });
  assert.ok(initialDocument.data.rebuiltSectionIds.includes(`scenario:${confirmed.data.id}`));
  const unrelatedModule = await service.run("upsertProjectModule", { cwd: fixture.projectRoot, key: "billing", label: "计费" });
  await service.run("projectDocument", { cwd: fixture.projectRoot });
  const renamed = await service.run("upsertProjectModule", { cwd: fixture.projectRoot, moduleId: module.data.id, key: "auth", label: "身份认证" });
  assert.equal(renamed.ok, true);
  const renamedView = await service.run("behaviorView", { cwd: fixture.projectRoot, id: confirmed.data.id });
  assert.ok(renamedView.data.mermaid.includes("身份认证"));
  const renamedDocument = await service.run("projectDocument", { cwd: fixture.projectRoot });
  assert.ok(renamedDocument.data.rebuiltSectionIds.includes(`scenario:${confirmed.data.id}`));
  assert.ok(renamedDocument.data.reusedSectionIds.includes(`module:${unrelatedModule.data.id}`));
  assert.equal(renamedView.data.record.lifecycle, "active");
  const repeat = await service.run("proposeKnowledge", {
    cwd: fixture.projectRoot, targetKind: "scenario", eventType: "verified-scenario", title: "登录认证", content: "用户经入口调用认证", scope: { modules: ["auth"], paths: ["src/service.mjs"] }, source: { type: "exploration", reference: "scenario-test-repeat" }, value,
    participants: [{ participantKey: "user", type: "actor", label: "用户" }, { participantKey: "auth", type: "module", moduleId: module.data.id, label: "认证" }], steps: [{ position: 10, fromParticipantKey: "user", toParticipantKey: "auth", messageType: "sync", label: "提交凭据", relationId: relation.data.id, evidence: [] }],
  });
  assert.equal(repeat.data.action, "noop");

  const changedRelation = await service.run("upsertRelation", {
    cwd: fixture.projectRoot, id: relation.data.id, expectedRevision: relation.data.revision, relationType: "calls", from: { label: "入口", module: "auth" }, to: { label: "认证", module: "auth" }, evidence: [{ path: "src/service.mjs" }], title: "入口调用认证", content: "入口以当前凭据调用认证服务", scope: { modules: ["auth"], paths: ["src/service.mjs"] },
  });
  assert.equal(changedRelation.ok, true);
  const reviewed = await service.run("reviewStale", { cwd: fixture.projectRoot });
  assert.ok(reviewed.data.staleRecordIds.includes(confirmed.data.id));
  const history = await service.run("recordHistory", { cwd: fixture.projectRoot, targetKind: "scenario", recordId: confirmed.data.id });
  for (const [reference, stepEvidence] of [
    ["missing-step", []],
    ["duplicate-step", [
      { stepId: confirmed.data.steps[0].stepId, evidence: [] },
      { stepId: confirmed.data.steps[0].stepId, evidence: [] },
    ]],
    ["unknown-step", [{ stepId: "step_unknown", evidence: [] }]],
  ]) {
    const invalidRefresh = await service.run("proposeRecordMaintenance", {
      cwd: fixture.projectRoot, targetKind: "scenario", targetRecordId: confirmed.data.id, action: "refresh-evidence",
      baseRevision: history.data.currentRevision, baseFingerprint: history.data.currentFingerprint,
      proposal: { stepEvidence }, reasoning: "无效 stepId 必须被拒绝。", source: { type: "verification", reference },
    });
    assert.equal(invalidRefresh.ok, false);
  }
  const refresh = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot, targetKind: "scenario", targetRecordId: confirmed.data.id, action: "refresh-evidence", baseRevision: history.data.currentRevision, baseFingerprint: history.data.currentFingerprint,
    proposal: { stepEvidence: confirmed.data.steps.map((step) => ({ stepId: step.stepId, evidence: [] })) }, reasoning: "关系实现已复核，刷新依赖快照。", source: { type: "verification", reference: "scenario-refresh" },
  });
  assert.equal(refresh.ok, true);
  const interrupted = new CompassService({
    home: fixture.compassHome,
    faultInjection: {
      afterSnapshot() {
        throw new Error("fault-after-scenario-snapshot");
      },
    },
  });
  const failedRefresh = await interrupted.run("confirmRecordMaintenance", { cwd: fixture.projectRoot, id: refresh.data.candidate.id });
  assert.equal(failedRefresh.ok, false);
  const refreshed = await service.run("confirmRecordMaintenance", { cwd: fixture.projectRoot, id: refresh.data.candidate.id });
  assert.equal(refreshed.ok, true);
  assert.equal(refreshed.data.currentHead.revision, 2);
  assert.ok(refreshed.data.affectedSectionIds.includes(`scenario:${confirmed.data.id}`));

  const current = refreshed.data.currentHead;
  const revised = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot, targetKind: "scenario", targetRecordId: current.id, action: "revise-record",
    baseRevision: refreshed.data.currentRevision, baseFingerprint: refreshed.data.history.currentFingerprint,
    proposal: {
      title: current.title,
      content: "用户经入口完成身份认证",
      scope: current.scope,
      participants: current.participants,
      steps: current.steps.map((step) => ({
        stepId: step.stepId,
        position: step.position,
        fromParticipantRef: step.fromParticipantId,
        toParticipantRef: step.toParticipantId,
        messageType: step.messageType,
        label: step.label,
        relationId: step.relationId,
        evidence: step.evidence,
      })),
    },
    reasoning: "修订描述但保留既有身份。", source: { type: "verification", reference: "scenario-revise" },
  });
  assert.equal(revised.ok, true);
  const revisedResult = await service.run("confirmRecordMaintenance", { cwd: fixture.projectRoot, id: revised.data.candidate.id });
  assert.equal(revisedResult.ok, true);
  assert.deepEqual(revisedResult.data.currentHead.participants.map((item) => item.participantId), current.participants.map((item) => item.participantId));
  assert.deepEqual(revisedResult.data.currentHead.steps.map((item) => item.stepId), current.steps.map((item) => item.stepId));
});
