import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { projectDir } from "../../plugins/compass-workflow/core/paths.mjs";
import { resolveProject } from "../../plugins/compass-workflow/core/project-identity.mjs";
import { createFixture } from "../compass-v1/helpers.mjs";

test("export 包含 revision 和维护候选审计数据，排除派生视图", async (t) => {
  const fixture = await createFixture(t);
  const project = await resolveProject(fixture.projectRoot, fixture.compassHome);
  const root = projectDir(project.projectId, fixture.compassHome);
  await mkdir(join(root, "revisions", "baseline-fact", "base_export"), { recursive: true });
  await mkdir(join(root, "maintenance-candidates"), { recursive: true });
  await mkdir(join(root, "derived", "documents"), { recursive: true });
  await writeFile(join(root, "revisions", "baseline-fact", "base_export", "00000001.json"), "{\"revision\":1}\n");
  await writeFile(join(root, "maintenance-candidates", "maint_export.json"), "{\"id\":\"maint_export\"}\n");
  await writeFile(join(root, "derived", "documents", "project-overview.md"), "# 派生文档\n");

  const result = await new CompassService({ home: fixture.compassHome }).run("exportData", { cwd: fixture.projectRoot });
  assert.equal(result.ok, true);
  assert.deepEqual(result.data.data.revisions["baseline-fact"].base_export["00000001.json"], { revision: 1 });
  assert.deepEqual(result.data.data["maintenance-candidates"]["maint_export.json"], { id: "maint_export" });
  assert.equal(Object.hasOwn(result.data.data, "derived"), false);
});
