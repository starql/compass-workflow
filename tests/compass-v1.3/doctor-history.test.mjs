import assert from "node:assert/strict";
import test from "node:test";
import { writeImmutableJson } from "../../plugins/compass-workflow/core/atomic-store.mjs";
import { auditRevisionHistory } from "../../plugins/compass-workflow/core/revision-doctor.mjs";
import {
  createInitialRevisionSnapshot,
  revisionPath,
  writeCurrentRecord,
  writeRevisionSnapshot,
} from "../../plugins/compass-workflow/core/revision-store.mjs";
import { ensureProfile } from "../../plugins/compass-workflow/core/profile.mjs";
import { resolveProject } from "../../plugins/compass-workflow/core/project-identity.mjs";
import { baselineInput, createFixture } from "../compass-v1/helpers.mjs";

function record(projectId, overrides = {}) {
  const input = baselineInput();
  return {
    schemaVersion: 1,
    id: "base_doctor_history",
    projectId,
    kind: "baseline-fact",
    title: input.title,
    content: input.content,
    scope: input.scope,
    authority: input.authority,
    lifecycle: input.lifecycle,
    evidence: [],
    provenance: input.provenance,
    verification: { status: "verified", issues: [] },
    sensitivity: "normal",
    revision: 1,
    supersedes: [],
    createdAt: "2026-07-31T00:00:00.000Z",
    updatedAt: "2026-07-31T00:00:00.000Z",
    ...overrides,
  };
}

async function setup(t) {
  const fixture = await createFixture(t);
  const project = await resolveProject(fixture.projectRoot, fixture.compassHome);
  await ensureProfile(project, fixture.compassHome);
  return { ...fixture, project };
}

test("doctor 对健康历史不报告问题，并把 legacy 标记为 partial", async (t) => {
  const { compassHome, project } = await setup(t);
  const managed = await createInitialRevisionSnapshot(
    project.projectId,
    "baseline-fact",
    record(project.projectId),
    {},
    compassHome,
  );
  await writeCurrentRecord(project.projectId, "baseline-fact", managed.record.id, managed.record, compassHome);
  assert.deepEqual(await auditRevisionHistory(project.projectId, compassHome), []);

  const legacy = record(project.projectId, { id: "base_legacy_doctor", revision: 3 });
  await writeCurrentRecord(project.projectId, "baseline-fact", legacy.id, legacy, compassHome);
  const issues = await auditRevisionHistory(project.projectId, compassHome);
  assert.deepEqual(issues.filter((item) => item.recordId === legacy.id), [{
    code: "legacy_partial_history",
    severity: "warning",
    recordKind: "baseline-fact",
    recordId: legacy.id,
    revision: 3,
  }]);
});

test("doctor 报告缺 current snapshot、孤立版本、身份不符与 parent 断裂", async (t) => {
  const { compassHome, project } = await setup(t);
  const missing = record(project.projectId, {
    id: "base_missing_snapshot",
    history: { managed: true, complete: true, earliestAvailableRevision: 1 },
  });
  await writeCurrentRecord(project.projectId, "baseline-fact", missing.id, missing, compassHome);

  const first = await createInitialRevisionSnapshot(
    project.projectId,
    "baseline-fact",
    record(project.projectId, { id: "base_orphan" }),
    {},
    compassHome,
  );
  await writeCurrentRecord(project.projectId, "baseline-fact", first.record.id, first.record, compassHome);
  await writeRevisionSnapshot(
    project.projectId,
    "baseline-fact",
    { ...first.record, revision: 2, title: "未切换的快照" },
    1,
    { action: "direct-update" },
    compassHome,
  );

  const broken = record(project.projectId, {
    id: "base_parent_missing",
    revision: 3,
    history: { managed: true, complete: true, earliestAvailableRevision: 1 },
  });
  await writeCurrentRecord(project.projectId, "baseline-fact", broken.id, broken, compassHome);
  await writeRevisionSnapshot(
    project.projectId,
    "baseline-fact",
    broken,
    2,
    { action: "direct-update" },
    compassHome,
  );

  const identity = record(project.projectId, {
    id: "base_identity_mismatch",
    history: { managed: true, complete: true, earliestAvailableRevision: 1 },
  });
  await writeCurrentRecord(project.projectId, "baseline-fact", identity.id, identity, compassHome);
  await writeImmutableJson(
    await revisionPath(project.projectId, "baseline-fact", identity.id, 1, compassHome),
    { projectId: "wrong-project" },
  );

  const issues = await auditRevisionHistory(project.projectId, compassHome);
  assert.ok(issues.some((item) => item.code === "missing-current-snapshot" && item.recordId === missing.id));
  assert.ok(issues.some((item) => item.code === "orphan-revision" && item.recordId === first.record.id && item.revision === 2));
  assert.ok(issues.some((item) => item.code === "revision-parent-missing" && item.recordId === broken.id && item.parentRevision === 2));
  assert.ok(issues.some((item) => item.code === "revision-identity-mismatch" && item.recordId === identity.id));
});
