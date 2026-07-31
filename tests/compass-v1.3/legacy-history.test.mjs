import assert from "node:assert/strict";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import {
  createNextRevisionSnapshot,
  ensureBaseSnapshot,
  readRecordHistory,
  writeCurrentRecord,
} from "../../plugins/compass-workflow/core/revision-store.mjs";
import { ensureProfile } from "../../plugins/compass-workflow/core/profile.mjs";
import { resolveProject } from "../../plugins/compass-workflow/core/project-identity.mjs";
import { createFixture } from "../compass-v1/helpers.mjs";

test("旧 revision 3 只建立 legacy snapshot，并明确标记不完整历史", async (t) => {
  const fixture = await createFixture(t);
  const project = await resolveProject(fixture.projectRoot, fixture.compassHome);
  await ensureProfile(project, fixture.compassHome);
  const legacy = {
    schemaVersion: 1,
    id: "base_legacy_history",
    projectId: project.projectId,
    kind: "baseline-fact",
    title: "旧记录",
    content: "旧记录没有版本快照。",
    scope: { modules: [], paths: [] },
    authority: "evidence-supported",
    lifecycle: "active",
    evidence: [],
    provenance: [],
    verification: { status: "verified", issues: [] },
    sensitivity: "normal",
    revision: 3,
    supersedes: [],
    createdAt: "2026-07-31T00:00:00.000Z",
    updatedAt: "2026-07-31T00:00:00.000Z",
  };
  await writeCurrentRecord(project.projectId, "baseline-fact", legacy.id, legacy, fixture.compassHome);
  const readOnlyHistory = await readRecordHistory(
    project.projectId,
    "baseline-fact",
    legacy.id,
    fixture.compassHome,
  );
  assert.equal(readOnlyHistory.revisions.length, 0);
  assert.equal(await lstat(join(
    fixture.compassHome,
    "projects",
    project.projectId,
    "revisions",
  )).catch((error) => error.code === "ENOENT" ? null : Promise.reject(error)), null);
  const snapshot = await ensureBaseSnapshot(project.projectId, "baseline-fact", legacy, fixture.compassHome);
  assert.equal(snapshot.snapshot.change.action, "legacy-snapshot");
  assert.equal(snapshot.snapshot.parentRevision, null);
  const history = await readRecordHistory(project.projectId, "baseline-fact", legacy.id, fixture.compassHome);
  assert.equal(history.historyComplete, false);
  assert.equal(history.earliestAvailableRevision, 3);
  assert.equal(history.revisions.length, 1);
  assert.equal(history.warnings[0].code, "legacy_partial_history");

  const next = await createNextRevisionSnapshot(
    project.projectId,
    "baseline-fact",
    legacy,
    { ...legacy, title: "旧记录更新后" },
    { action: "direct-update" },
    fixture.compassHome,
  );
  assert.equal(next.record.history.earliestAvailableRevision, 3);
  assert.equal(next.record.history.complete, false);
});
