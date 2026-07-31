import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { persistProjectDocuments } from "../../plugins/compass-workflow/core/document-store.mjs";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { createFixture } from "../compass-v1/helpers.mjs";

const projectId = "prj_0123456789abcdef0123";
const overview = [{
  sectionId: "overview",
  documentType: "overview",
  outputPath: "project-overview.md",
  sourceKeys: [],
  markdown: "# Overview\n",
}];

test("允许 COMPASS_HOME 上层合法符号链接并完成首次创建", async () => {
  const root = await mkdtemp(join(tmpdir(), "compass-v12-home-link-"));
  const realHome = join(root, "real-home");
  const linkedHome = join(root, "linked-home");
  await mkdir(realHome);
  await symlink(realHome, linkedHome);

  const result = await persistProjectDocuments(projectId, overview, linkedHome);
  assert.equal(await readFile(join(result.documentsRoot, "project-overview.md"), "utf8"), "# Overview\n");
});

test("拒绝 documents 与 modules 边界内的恶意符号链接", async () => {
  const root = await mkdtemp(join(tmpdir(), "compass-v12-doc-link-"));
  const home = join(root, "home");
  const external = join(root, "external");
  await mkdir(join(home, "projects", projectId, "derived"), { recursive: true });
  await mkdir(external);
  await symlink(external, join(home, "projects", projectId, "derived", "documents"));

  await assert.rejects(
    persistProjectDocuments(projectId, overview, home),
    (error) => error?.code === "invalid_input",
  );

  const cleanHome = join(root, "clean-home");
  const first = await persistProjectDocuments(projectId, overview, cleanHome);
  await symlink(external, join(first.documentsRoot, "modules"));
  await assert.rejects(
    persistProjectDocuments(projectId, [
      ...overview,
      {
        sectionId: "module:mod_auth",
        documentType: "module",
        moduleId: "mod_auth",
        outputPath: "modules/mod_auth.md",
        sourceKeys: [],
        markdown: "# Auth\n",
      },
    ], cleanHome),
    (error) => error?.code === "invalid_input",
  );
});

test("拒绝绝对路径和父目录逃逸", async () => {
  const home = await mkdtemp(join(tmpdir(), "compass-v12-invalid-path-"));
  for (const outputPath of ["/tmp/outside.md", "../outside.md", "modules/../../outside.md"]) {
    await assert.rejects(
      persistProjectDocuments(projectId, [{ ...overview[0], outputPath }], home),
      (error) => error?.code === "invalid_input",
    );
  }
});

test("拒绝 section 占用 manifest 和存储锁", async () => {
  const home = await mkdtemp(join(tmpdir(), "compass-v12-reserved-path-"));
  for (const outputPath of ["manifest.json", ".document-store.lock"]) {
    await assert.rejects(
      persistProjectDocuments(projectId, [{ ...overview[0], outputPath }], home),
      (error) => error?.code === "invalid_input",
    );
  }
});

test("profile 与 state lock 拒绝 projectId 目录符号链接", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const project = await service.resolveProject({ cwd: fixture.projectRoot });
  const projectsRoot = join(fixture.compassHome, "projects");
  const projectRoot = join(projectsRoot, project.projectId);
  const external = await mkdtemp(join(tmpdir(), "compass-v12-profile-external-"));
  await mkdir(projectsRoot, { recursive: true });
  await rm(projectRoot, { recursive: true, force: true });
  await symlink(external, projectRoot);

  await assert.rejects(
    service.upsertProjectModule({ cwd: fixture.projectRoot, key: "auth" }),
    (error) => error?.code === "invalid_input",
  );
  await assert.rejects(stat(join(external, "profile.json")), { code: "ENOENT" });
  await assert.rejects(stat(join(external, ".state.lock")), { code: "ENOENT" });
});
