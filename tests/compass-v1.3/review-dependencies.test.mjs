import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  persistProjectDocuments,
  readDocumentDependencies,
} from "../../plugins/compass-workflow/core/document-store.mjs";

const projectId = "prj_0123456789abcdef0123";

test("只读依赖查询返回 record source key 对应 section", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "compass-v13-dependencies-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  await persistProjectDocuments(projectId, [{
    sectionId: "module:mod_auth",
    documentType: "module",
    moduleId: "mod_auth",
    outputPath: "modules/mod_auth.md",
    sourceKeys: ["record:base_auth", "record:base_auth"],
    markdown: "# Auth\n",
  }], home);

  const result = await readDocumentDependencies(projectId, ["record:base_auth", "record:missing"], home);
  assert.deepEqual(result.dependencies, {
    "record:base_auth": ["module:mod_auth"],
    "record:missing": [],
  });
  assert.deepEqual(result.warnings, []);
});

test("清单缺失或损坏时只读依赖查询返回 warning，不抛出", async (t) => {
  const home = await mkdtemp(join(tmpdir(), "compass-v13-dependency-warning-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  const missing = await readDocumentDependencies(projectId, ["record:base_auth"], home);
  assert.deepEqual(missing.dependencies, { "record:base_auth": [] });
  assert.equal(missing.warnings[0].code, "document_dependency_unavailable");

  const persisted = await persistProjectDocuments(projectId, [{
    sectionId: "overview",
    documentType: "overview",
    outputPath: "project-overview.md",
    sourceKeys: ["record:base_auth"],
    markdown: "# Overview\n",
  }], home);
  await writeFile(persisted.manifestPath, "{not-json");
  const corrupt = await readDocumentDependencies(projectId, ["record:base_auth"], home);
  assert.deepEqual(corrupt.dependencies, { "record:base_auth": [] });
  assert.equal(corrupt.warnings[0].code, "document_dependency_unavailable");
});
