import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import {
  baselineInput,
  createFixture,
  listProjectFiles,
  relationInput,
  writeProjectFile,
} from "../compass-v1/helpers.mjs";

test("独立目标项目跨任务生长、召回、改名、失效和完整恢复", async (t) => {
  const fixture = await createFixture(t);
  const originalFiles = await listProjectFiles(fixture.projectRoot);
  const firstTask = new CompassService({ env: fixture.env });

  const fact = await firstTask.upsertBaseline({
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  await firstTask.upsertRelation({
    cwd: fixture.projectRoot,
    ...relationInput({
      from: { key: "auth-service", label: "认证服务", module: "auth", path: "src/service.mjs" },
      to: { key: "api-entry", label: "API 入口", module: "api", path: "src/entry.mjs" },
      scope: { modules: ["auth", "api"], paths: ["src/service.mjs", "src/entry.mjs"] },
    }),
  });
  await firstTask.updateCoverage({
    cwd: fixture.projectRoot,
    observedPaths: ["src"],
    unknowns: [{ content: "尚未确认 API 错误映射", modules: ["api"], paths: ["src"] }],
  });
  const overview = await firstTask.projectDocument({ cwd: fixture.projectRoot });
  assert.match(overview.markdown, /跨模块关系/);
  assert.equal(overview.availableModules.length, 2);

  const secondTask = new CompassService({ env: fixture.env });
  const brief = await secondTask.brief({ cwd: fixture.projectRoot, query: "api 入口" });
  assert.ok(brief.documentHints.some((hint) => hint.moduleKey === "api"));
  const proposed = await secondTask.proposeKnowledge({
    cwd: fixture.projectRoot,
    targetKind: "experience",
    eventType: "constraint",
    title: "API 错误映射保持稳定",
    content: "API 模块对外错误码必须保持稳定。",
    scope: { modules: ["api"], paths: ["src/entry.mjs"] },
    source: { type: "user-statement", reference: "v1.2-real-acceptance" },
    value: { futureUseful: true, hardToRecompute: true, specific: true, scoped: true },
  });
  await secondTask.confirmCandidate({ cwd: fixture.projectRoot, id: proposed.record.id });

  const apiPage = await secondTask.projectDocument({ cwd: fixture.projectRoot, module: "api" });
  const renamed = await secondTask.upsertProjectModule({
    cwd: fixture.projectRoot,
    moduleId: apiPage.module.moduleId,
    key: "gateway",
    label: "Gateway",
  });
  const oldAliasPage = await secondTask.projectDocument({ cwd: fixture.projectRoot, module: "api" });
  assert.equal(oldAliasPage.module.moduleId, renamed.id);

  await writeProjectFile(fixture.projectRoot, "src/service.mjs", "export const authenticate = () => false;\n");
  const stale = await secondTask.projectDocument({ cwd: fixture.projectRoot, module: "auth" });
  assert.match(stale.markdown, /待复核/);
  await secondTask.upsertBaseline({
    cwd: fixture.projectRoot,
    ...baselineInput({
      id: fact.id,
      content: "auth 模块拒绝所有未通过认证的令牌。",
    }),
  });
  const refreshed = await secondTask.projectDocument({ cwd: fixture.projectRoot, module: "auth" });
  assert.match(refreshed.markdown, /拒绝所有未通过认证的令牌/);

  await writeFile(refreshed.path, "tampered\n");
  const repaired = await secondTask.projectDocument({ cwd: fixture.projectRoot, module: "auth" });
  assert.deepEqual(repaired.rebuiltSectionIds, [repaired.sectionId]);
  assert.notEqual(await readFile(repaired.path, "utf8"), "tampered\n");

  const documentsRoot = repaired.path.split("/modules/")[0];
  await rm(documentsRoot, { recursive: true });
  const recovered = await secondTask.projectDocument({ cwd: fixture.projectRoot });
  assert.equal(recovered.rebuiltSectionIds.length, recovered.availableModules.length + 1);
  assert.deepEqual(await listProjectFiles(fixture.projectRoot), originalFiles);
});
