import assert from "node:assert/strict";
import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { writeImmutableJson } from "../../plugins/compass-workflow/core/atomic-store.mjs";
import {
  createInitialRevisionSnapshot,
  createNextRevisionSnapshot,
  readRecordHistory,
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
    id: "base_revision_test",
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

test("不可变快照只能复用相同内容，不能被覆盖", async (t) => {
  const { compassHome, project } = await setup(t);
  const path = await revisionPath(project.projectId, "baseline-fact", "base_revision_test", 1, compassHome);
  const first = await writeImmutableJson(path, { value: 1 });
  const repeated = await writeImmutableJson(path, { value: 1 });
  assert.equal(first.created, true);
  assert.equal(repeated.reused, true);
  await assert.rejects(
    () => writeImmutableJson(path, { value: 2 }),
    (error) => error.code === "store_corrupt",
  );
});

test("revision 路径拒绝符号链接和目录逃逸", async (t) => {
  const { compassHome, fixtureRoot, project } = await setup(t);
  const revisions = join(compassHome, "projects", project.projectId, "revisions");
  await mkdir(revisions, { recursive: true });
  await symlink(fixtureRoot, join(revisions, "baseline-fact"));
  await assert.rejects(
    () => revisionPath(project.projectId, "baseline-fact", "base_revision_test", 1, compassHome),
    (error) => error.code === "invalid_input",
  );
  await assert.rejects(
    () => revisionPath(project.projectId, "baseline-fact", "../escape", 1, compassHome),
    (error) => error.code === "invalid_input",
  );
});

test("孤立 revision 被跳过，新快照仍指向 current head", async (t) => {
  const { compassHome, project } = await setup(t);
  const initial = record(project.projectId);
  const created = await createInitialRevisionSnapshot(project.projectId, "baseline-fact", initial, {}, compassHome);
  await writeCurrentRecord(project.projectId, "baseline-fact", initial.id, created.record, compassHome);

  const orphan = { ...created.record, revision: 2, title: "未切换的孤立版本" };
  await writeRevisionSnapshot(
    project.projectId,
    "baseline-fact",
    orphan,
    1,
    { action: "direct-update", createdAt: "2026-07-31T00:01:00.000Z" },
    compassHome,
  );
  const next = await createNextRevisionSnapshot(
    project.projectId,
    "baseline-fact",
    created.record,
    { ...created.record, title: "跳过孤立版本后的更新" },
    { action: "direct-update", createdAt: "2026-07-31T00:02:00.000Z" },
    compassHome,
  );
  assert.equal(next.nextRevision, 3);
  assert.equal(next.snapshot.parentRevision, 1);
  assert.equal(next.record.history.complete, true);
});

test("受管理历史沿 parent 链读取，并单独统计孤立快照", async (t) => {
  const { compassHome, project } = await setup(t);
  const initial = record(project.projectId);
  const created = await createInitialRevisionSnapshot(project.projectId, "baseline-fact", initial, {}, compassHome);
  await writeCurrentRecord(project.projectId, "baseline-fact", initial.id, created.record, compassHome);
  const second = await createNextRevisionSnapshot(
    project.projectId,
    "baseline-fact",
    created.record,
    { ...created.record, title: "第二版" },
    { action: "direct-update", createdAt: "2026-07-31T00:03:00.000Z" },
    compassHome,
  );
  await writeCurrentRecord(project.projectId, "baseline-fact", initial.id, second.record, compassHome);
  const history = await readRecordHistory(project.projectId, "baseline-fact", initial.id, compassHome);
  assert.deepEqual(history.revisions.map((item) => item.revision), [2, 1]);
  assert.equal(history.historyComplete, true);
  assert.equal(history.orphanCount, 0);
  assert.match(history.currentFingerprint, /^sha256:/);
});
