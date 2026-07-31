import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { listMaintenanceCandidates } from "../../plugins/compass-workflow/core/maintenance-candidates.mjs";
import { ensureProfile } from "../../plugins/compass-workflow/core/profile.mjs";
import { resolveProject } from "../../plugins/compass-workflow/core/project-identity.mjs";
import { createFixture } from "../compass-v1/helpers.mjs";

test("维护候选目录拒绝符号链接", async (t) => {
  const fixture = await createFixture(t);
  const project = await resolveProject(fixture.projectRoot, fixture.compassHome);
  await ensureProfile(project, fixture.compassHome);
  const projectStore = join(fixture.compassHome, "projects", project.projectId);
  const outside = join(fixture.fixtureRoot, "outside");
  await mkdir(outside);
  const candidateDir = join(projectStore, "maintenance-candidates");
  await rm(candidateDir, { recursive: true, force: true });
  await symlink(outside, candidateDir);
  await assert.rejects(
    listMaintenanceCandidates(project.projectId, {}, fixture.compassHome),
    (error) => error?.code === "invalid_input",
  );
});

test("维护候选查询拒绝路径型 ID 和非法分页范围", async (t) => {
  const fixture = await createFixture(t);
  const project = await resolveProject(fixture.projectRoot, fixture.compassHome);
  await ensureProfile(project, fixture.compassHome);
  await assert.rejects(
    listMaintenanceCandidates(project.projectId, { id: "../escape" }, fixture.compassHome),
    (error) => error?.code === "invalid_input",
  );
  await assert.rejects(
    listMaintenanceCandidates(project.projectId, { limit: 51 }, fixture.compassHome),
    (error) => error?.code === "invalid_input",
  );
});
