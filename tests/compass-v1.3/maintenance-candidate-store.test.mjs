import assert from "node:assert/strict";
import test from "node:test";
import { upsertBaselineFact } from "../../plugins/compass-workflow/core/baseline.mjs";
import {
  listMaintenanceCandidates,
  proposeMaintenanceCandidate,
  rejectMaintenanceCandidate,
} from "../../plugins/compass-workflow/core/maintenance-candidates.mjs";
import { ensureProfile } from "../../plugins/compass-workflow/core/profile.mjs";
import { resolveProject } from "../../plugins/compass-workflow/core/project-identity.mjs";
import { baselineInput, createFixture } from "../compass-v1/helpers.mjs";

async function setup(t) {
  const fixture = await createFixture(t);
  const project = await resolveProject(fixture.projectRoot, fixture.compassHome);
  await ensureProfile(project, fixture.compassHome);
  const target = await upsertBaselineFact(project.projectId, baselineInput(), project.root, fixture.compassHome);
  const proposal = {
    targetKind: "baseline-fact",
    targetRecordId: target.id,
    action: "revise-record",
    baseRevision: target.revision,
    baseFingerprint: "sha256:base",
    proposal: {
      title: "认证服务只校验访问令牌",
      content: "认证服务只校验访问令牌。",
      scope: target.scope,
      evidence: [{ path: "src/service.mjs" }],
    },
    reasoning: "测试维护。",
    source: { type: "verification", reference: "test" },
  };
  return { ...fixture, project, target, proposal };
}

test("精确重复提议返回同一候选，列表可跨调用查询", async (t) => {
  const { project, target, proposal, compassHome } = await setup(t);
  const first = await proposeMaintenanceCandidate(
    project.projectId, project.root, proposal, target, compassHome, "sha256:base",
  );
  const second = await proposeMaintenanceCandidate(
    project.projectId, project.root, proposal, target, compassHome, "sha256:base",
  );
  assert.equal(second.action, "noop");
  assert.equal(second.candidate.id, first.candidate.id);
  const listed = await listMaintenanceCandidates(
    project.projectId,
    { targetRecordId: target.id, status: "candidate", limit: 20 },
    compassHome,
  );
  assert.deepEqual(listed.items.map((item) => item.id), [first.candidate.id]);
});

test("维护候选列表支持分页，拒绝为幂等软状态变更", async (t) => {
  const { project, target, proposal, compassHome } = await setup(t);
  const first = await proposeMaintenanceCandidate(
    project.projectId, project.root, proposal, target, compassHome, "sha256:base",
  );
  const second = await proposeMaintenanceCandidate(
    project.projectId,
    project.root,
    {
      ...proposal,
      proposal: { ...proposal.proposal, content: "认证服务校验访问令牌并拒绝空令牌。" },
    },
    target,
    compassHome,
    "sha256:base",
  );
  const page1 = await listMaintenanceCandidates(project.projectId, { limit: 1 }, compassHome);
  assert.equal(page1.items.length, 1);
  assert.equal(page1.truncated, true);
  const page2 = await listMaintenanceCandidates(
    project.projectId,
    { limit: 1, cursor: page1.nextCursor },
    compassHome,
  );
  assert.equal(page2.items.length, 1);
  assert.notEqual(page2.items[0].id, page1.items[0].id);

  const rejected = await rejectMaintenanceCandidate(project.projectId, first.candidate.id, compassHome);
  const repeated = await rejectMaintenanceCandidate(project.projectId, first.candidate.id, compassHome);
  assert.equal(rejected.status, "rejected");
  assert.equal(repeated.status, "rejected");
  assert.equal(second.candidate.status, "candidate");
});
