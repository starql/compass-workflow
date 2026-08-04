import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { persistProjectDocuments } from "../../plugins/compass-workflow/core/document-store.mjs";

const projectId = "prj_0123456789abcdef0123";

function sections(moduleMarkdown = "# Auth\n", overviewMarkdown = "# Overview\n") {
  return [
    {
      sectionId: "overview",
      documentType: "overview",
      outputPath: "project-overview.md",
      sourceKeys: ["profile:summary"],
      markdown: overviewMarkdown,
    },
    {
      sectionId: "module:mod_auth",
      documentType: "module",
      moduleId: "mod_auth",
      outputPath: "modules/mod_auth.md",
      sourceKeys: ["record:base_auth"],
      markdown: moduleMarkdown,
    },
  ];
}

test("文档按 section 重建、复用、修复篡改并删除 orphan", async () => {
  const home = await mkdtemp(join(tmpdir(), "compass-v12-docs-"));
  const first = await persistProjectDocuments(projectId, sections(), home);
  assert.deepEqual(first.rebuiltSectionIds, ["module:mod_auth", "overview"]);
  assert.deepEqual(first.reusedSectionIds, []);
  assert.equal((await stat(join(first.documentsRoot, "project-overview.md"))).mode & 0o777, 0o600);
  assert.equal((await stat(first.manifestPath)).mode & 0o777, 0o600);

  const manifestMtime = (await stat(first.manifestPath)).mtimeMs;
  const second = await persistProjectDocuments(projectId, sections(), home);
  assert.deepEqual(second.rebuiltSectionIds, []);
  assert.deepEqual(second.reusedSectionIds, ["module:mod_auth", "overview"]);
  assert.equal((await stat(second.manifestPath)).mtimeMs, manifestMtime);

  await writeFile(join(first.documentsRoot, "modules", "mod_auth.md"), "tampered\n");
  const repaired = await persistProjectDocuments(projectId, sections(), home);
  assert.deepEqual(repaired.rebuiltSectionIds, ["module:mod_auth"]);
  assert.deepEqual(repaired.reusedSectionIds, ["overview"]);
  assert.equal(await readFile(join(first.documentsRoot, "modules", "mod_auth.md"), "utf8"), "# Auth\n");

  const removed = await persistProjectDocuments(projectId, sections().slice(0, 1), home);
  assert.deepEqual(removed.removedSectionIds, ["module:mod_auth"]);
  await assert.rejects(stat(join(first.documentsRoot, "modules", "mod_auth.md")), { code: "ENOENT" });
});

test("删除失败保留 pendingRemovals 并在下一次重试", async () => {
  const home = await mkdtemp(join(tmpdir(), "compass-v12-pending-"));
  const first = await persistProjectDocuments(projectId, sections(), home);
  const modulePath = join(first.documentsRoot, "modules", "mod_auth.md");
  const original = await readFile(modulePath, "utf8");
  await rm(modulePath);
  await mkdir(modulePath);

  const pending = await persistProjectDocuments(projectId, sections().slice(0, 1), home);
  assert.deepEqual(pending.manifest.pendingRemovals, [{
    sectionId: "module:mod_auth",
    outputPath: "modules/mod_auth.md",
  }]);
  assert.equal(pending.warnings[0].code, "orphan_remove_failed");

  await rm(modulePath, { recursive: true });
  await writeFile(modulePath, original);
  const retried = await persistProjectDocuments(projectId, sections().slice(0, 1), home);
  assert.deepEqual(retried.manifest.pendingRemovals, []);
  assert.deepEqual(retried.removedSectionIds, ["module:mod_auth"]);
});

test("section 身份迁移但复用输出路径时不会误删新文档", async () => {
  const home = await mkdtemp(join(tmpdir(), "compass-v12-section-move-"));
  await persistProjectDocuments(projectId, sections(), home);
  const migrated = sections().map((section) => section.sectionId === "module:mod_auth"
    ? { ...section, sectionId: "module:mod_identity", markdown: "# Identity\n" }
    : section);

  const result = await persistProjectDocuments(projectId, migrated, home);
  assert.deepEqual(result.removedSectionIds, ["module:mod_auth"]);
  assert.equal(
    await readFile(join(result.documentsRoot, "modules", "mod_auth.md"), "utf8"),
    "# Identity\n",
  );
});

test("同一 section 改用面向人的路径时清理旧文件", async () => {
  const home = await mkdtemp(join(tmpdir(), "compass-v12-readable-path-"));
  const first = await persistProjectDocuments(projectId, sections(), home);
  const readable = sections().map((section) => section.sectionId === "module:mod_auth"
    ? { ...section, outputPath: "模块认知/认证.md", markdown: "# 认证\n" }
    : section);

  const result = await persistProjectDocuments(projectId, readable, home);
  assert.ok(result.rebuiltSectionIds.includes("module:mod_auth"));
  assert.equal(await readFile(join(result.documentsRoot, "模块认知", "认证.md"), "utf8"), "# 认证\n");
  await assert.rejects(stat(join(first.documentsRoot, "modules", "mod_auth.md")), { code: "ENOENT" });
});

test("manifest 损坏时全部重建", async () => {
  const home = await mkdtemp(join(tmpdir(), "compass-v12-corrupt-manifest-"));
  const first = await persistProjectDocuments(projectId, sections(), home);
  await writeFile(first.manifestPath, "{not-json");

  const rebuilt = await persistProjectDocuments(projectId, sections(), home);
  assert.deepEqual(rebuilt.rebuiltSectionIds, ["module:mod_auth", "overview"]);
  assert.deepEqual(rebuilt.reusedSectionIds, []);
});

test("文档存储锁忙时返回稳定错误", async () => {
  const home = await mkdtemp(join(tmpdir(), "compass-v12-document-lock-"));
  const first = await persistProjectDocuments(projectId, sections(), home);
  const lockPath = join(first.documentsRoot, ".document-store.lock");
  await writeFile(lockPath, "occupied", { mode: 0o600 });

  await assert.rejects(
    persistProjectDocuments(projectId, sections(), home),
    (error) => error?.code === "store_busy",
  );
  await rm(lockPath);
});
