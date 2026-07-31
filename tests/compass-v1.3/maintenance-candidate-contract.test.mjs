import assert from "node:assert/strict";
import test from "node:test";
import { upsertBaselineFact } from "../../plugins/compass-workflow/core/baseline.mjs";
import {
  MAINTENANCE_ACTIONS,
  proposeMaintenanceCandidate,
} from "../../plugins/compass-workflow/core/maintenance-candidates.mjs";
import { ensureProfile } from "../../plugins/compass-workflow/core/profile.mjs";
import { resolveProject } from "../../plugins/compass-workflow/core/project-identity.mjs";
import { baselineInput, createFixture } from "../compass-v1/helpers.mjs";

async function setup(t) {
  const fixture = await createFixture(t);
  const project = await resolveProject(fixture.projectRoot, fixture.compassHome);
  await ensureProfile(project, fixture.compassHome);
  const target = await upsertBaselineFact(
    project.projectId,
    baselineInput(),
    project.root,
    fixture.compassHome,
  );
  return { ...fixture, project, target };
}

function input(target, overrides = {}) {
  return {
    targetKind: "baseline-fact",
    targetRecordId: target.id,
    action: "revise-record",
    baseRevision: target.revision,
    baseFingerprint: "sha256:base",
    proposal: {
      title: "认证服务只校验访问令牌",
      content: "认证服务拒绝刷新令牌，只校验访问令牌。",
      scope: target.scope,
      evidence: [{ path: "src/service.mjs" }],
    },
    reasoning: "当前代码区分了两类令牌。",
    source: { type: "exploration", reference: "task:test" },
    ...overrides,
  };
}

test("维护动作枚举固定为刷新、修订和退役", () => {
  assert.deepEqual([...MAINTENANCE_ACTIONS], [
    "refresh-evidence",
    "revise-record",
    "retire-record",
  ]);
});

test("revise proposal 在提议时归一化为完整 proposedState 并冻结证据", async (t) => {
  const { project, target, compassHome } = await setup(t);
  const result = await proposeMaintenanceCandidate(
    project.projectId,
    project.root,
    input(target),
    target,
    compassHome,
    "sha256:base",
  );
  assert.equal(result.action, "created");
  assert.equal(result.candidate.proposedState.id, target.id);
  assert.equal(result.candidate.proposedState.lifecycle, "active");
  assert.match(result.candidate.proposedState.evidence[0].fileHash, /^sha256:/);
  assert.match(result.candidate.proposedFingerprint, /^sha256:/);
});

test("refresh 只接受 needs-review，retire 保留正文并转为 superseded", async (t) => {
  const { project, target, compassHome } = await setup(t);
  await assert.rejects(
    proposeMaintenanceCandidate(
      project.projectId,
      project.root,
      input(target, {
        action: "refresh-evidence",
        proposal: { evidence: [{ path: "src/service.mjs" }] },
      }),
      target,
      compassHome,
      "sha256:base",
    ),
    (error) => error?.code === "invalid_input",
  );

  const retired = await proposeMaintenanceCandidate(
    project.projectId,
    project.root,
    input(target, {
      action: "retire-record",
      proposal: {},
      reasoning: "该认知已经不再作为当前事实。",
    }),
    target,
    compassHome,
    "sha256:base",
  );
  assert.equal(retired.candidate.proposedState.content, target.content);
  assert.equal(retired.candidate.proposedState.lifecycle, "superseded");
});

test("普通候选和基础版本变化不能进入维护候选", async (t) => {
  const { project, target, compassHome } = await setup(t);
  await assert.rejects(
    proposeMaintenanceCandidate(
      project.projectId,
      project.root,
      input(target),
      { ...target, candidate: { proposedAction: "create-candidate" } },
      compassHome,
      "sha256:base",
    ),
    (error) => error?.code === "invalid_input",
  );
  await assert.rejects(
    proposeMaintenanceCandidate(
      project.projectId,
      project.root,
      input(target, { baseRevision: target.revision + 1 }),
      target,
      compassHome,
      "sha256:base",
    ),
    (error) => error?.code === "revision_conflict",
  );
});
