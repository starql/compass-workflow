import assert from "node:assert/strict";
import test from "node:test";
import {
  createInitialRevisionSnapshot,
  createNextRevisionSnapshot,
  findOrphanSnapshots,
  writeCurrentRecord,
} from "../../plugins/compass-workflow/core/revision-store.mjs";
import { ensureProfile } from "../../plugins/compass-workflow/core/profile.mjs";
import { resolveProject } from "../../plugins/compass-workflow/core/project-identity.mjs";
import { createFixture } from "../compass-v1/helpers.mjs";

function record(projectId) {
  return {
    schemaVersion: 1,
    id: "base_recovery_test",
    projectId,
    kind: "baseline-fact",
    title: "恢复测试",
    content: "用于验证 revision 恢复。",
    scope: { modules: [], paths: [] },
    authority: "evidence-supported",
    lifecycle: "active",
    evidence: [],
    provenance: [],
    verification: { status: "verified", issues: [] },
    sensitivity: "normal",
    revision: 1,
    supersedes: [],
    createdAt: "2026-07-31T00:00:00.000Z",
    updatedAt: "2026-07-31T00:00:00.000Z",
  };
}

test("head 未切换时，孤立 snapshot 可被识别且后续写入跳号", async (t) => {
  const fixture = await createFixture(t);
  const project = await resolveProject(fixture.projectRoot, fixture.compassHome);
  await ensureProfile(project, fixture.compassHome);
  const first = await createInitialRevisionSnapshot(project.projectId, "baseline-fact", record(project.projectId), {}, fixture.compassHome);
  await writeCurrentRecord(project.projectId, "baseline-fact", first.record.id, first.record, fixture.compassHome);
  const pending = await createNextRevisionSnapshot(
    project.projectId,
    "baseline-fact",
    first.record,
    { ...first.record, title: "待恢复版本" },
    { action: "revise-record", candidateId: "maint_0123456789abcdef0123", operationFingerprint: "sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" },
    fixture.compassHome,
  );
  const orphans = await findOrphanSnapshots(project.projectId, "baseline-fact", first.record.id, fixture.compassHome);
  assert.deepEqual(orphans.map((item) => item.revision), [pending.nextRevision]);
  const subsequent = await createNextRevisionSnapshot(
    project.projectId,
    "baseline-fact",
    first.record,
    { ...first.record, title: "后续更新" },
    { action: "direct-update" },
    fixture.compassHome,
  );
  assert.equal(subsequent.nextRevision, 3);
  assert.equal(subsequent.snapshot.parentRevision, 1);
});
