import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import {
  baselineInput,
  createFixture,
  readJson,
  relationInput,
  writeProjectFile,
} from "../compass-v1/helpers.mjs";

test("证据 dirty 只反映证据路径，不受仓库其他改动影响", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  await writeProjectFile(fixture.projectRoot, "src/unrelated.mjs", "export const changed = true;\n");

  const cleanEvidence = await service.upsertBaseline({
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  assert.equal(cleanEvidence.evidence[0].dirty, false);

  const project = await service.resolveProject({ cwd: fixture.projectRoot });
  const recordPath = join(
    "projects",
    project.projectId,
    "baseline",
    `${cleanEvidence.id}.json`,
  );
  const stored = await readJson(join(fixture.compassHome, recordPath));
  stored.evidence[0].dirty = true;
  await writeProjectFile(
    fixture.compassHome,
    recordPath,
    `${JSON.stringify(stored, null, 2)}\n`,
  );
  await service.reviewStale({ cwd: fixture.projectRoot });
  const refreshed = await service.view({
    cwd: fixture.projectRoot,
    query: cleanEvidence.id,
  });
  assert.equal(refreshed.baseline[0].evidence[0].dirty, false);

  await writeProjectFile(
    fixture.projectRoot,
    "src/service.mjs",
    "export function authenticate() { return false; }\n",
  );
  const dirtyEvidence = await service.upsertBaseline({
    cwd: fixture.projectRoot,
    ...baselineInput({ title: "认证服务实现已在工作区修改" }),
  });
  assert.equal(dirtyEvidence.evidence[0].dirty, true);
});

test("知识查询支持记录 ID 和跨字段多关键词匹配", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const baseline = await service.upsertBaseline({
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  const relation = await service.upsertRelation({
    cwd: fixture.projectRoot,
    ...relationInput(),
  });
  const memory = await service.remember({
    cwd: fixture.projectRoot,
    title: "中文文档命名约定",
    content: "项目文档优先使用中文文件名。",
    scope: { modules: ["docs"], paths: ["docs"] },
  });

  const byId = await service.view({ cwd: fixture.projectRoot, query: baseline.id });
  assert.deepEqual(byId.baseline.map((record) => record.id), [baseline.id]);

  const byTerms = await service.view({
    cwd: fixture.projectRoot,
    query: "认证 登录 令牌 auth",
  });
  assert.deepEqual(byTerms.baseline.map((record) => record.id), [baseline.id]);

  const relationTerms = await service.searchRelations({
    cwd: fixture.projectRoot,
    query: "登录 calls 认证 src/entry",
  });
  assert.deepEqual(relationTerms.map((record) => record.id), [relation.id]);

  const memoryById = await service.view({ cwd: fixture.projectRoot, query: memory.id });
  assert.deepEqual(memoryById.memories.map((record) => record.id), [memory.id]);
});
