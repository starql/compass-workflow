import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { createFixture, relationInput, readJson } from "../compass-v1/helpers.mjs";

test("coverage 合并观察范围、未知重开并登记 unknown-only 模块", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const project = await service.resolveProject({ cwd: fixture.projectRoot });
  const first = await service.updateCoverage({
    cwd: fixture.projectRoot,
    observedPaths: ["src"],
    unknowns: [{ content: "尚未确认刷新流程", modules: ["auth"], paths: ["src/service.mjs"] }],
  });
  const unknown = first.unknowns[0];
  const resolved = await service.updateCoverage({
    cwd: fixture.projectRoot,
    observedPaths: ["src/entry.mjs"],
    resolvedUnknownIds: [unknown.id],
  });
  assert.equal(resolved.unknowns[0].status, "resolved");
  const reopened = await service.updateCoverage({
    cwd: fixture.projectRoot,
    unknowns: [{ content: "尚未确认刷新流程", modules: ["auth"], paths: ["src/service.mjs"] }],
  });
  assert.equal(reopened.unknowns[0].id, unknown.id);
  assert.equal(reopened.unknowns[0].status, "open");
  assert.deepEqual(reopened.paths, ["src", "src/entry.mjs"]);
  const profile = await readJson(join(fixture.compassHome, "projects", project.projectId, "profile.json"));
  assert.equal(profile.modules[0].key, "auth");
});

test("1.0 地图显示 structured unknown 内容且 stale review 无变化不写入", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const relation = await service.upsertRelation({ cwd: fixture.projectRoot, ...relationInput() });
  await service.updateCoverage({
    cwd: fixture.projectRoot,
    unknowns: [{ content: "尚未确认认证失败分支", modules: ["auth"], paths: ["src/service.mjs"] }],
  });
  const map = await service.projectMap({ cwd: fixture.projectRoot, module: "auth" });
  assert.match(map.markdown, /尚未确认认证失败分支/);
  assert.ok(!map.markdown.includes("\[object Object\]"));

  const project = await service.resolveProject({ cwd: fixture.projectRoot });
  const recordPath = join(fixture.compassHome, "projects", project.projectId, "relations", `${relation.id}.json`);
  const before = await stat(recordPath);
  await service.reviewStale({ cwd: fixture.projectRoot });
  const afterFirst = await stat(recordPath);
  await service.reviewStale({ cwd: fixture.projectRoot });
  const afterSecond = await stat(recordPath);
  assert.equal(afterSecond.mtimeMs, afterFirst.mtimeMs, "没有语义变化时第二次 review 不应写入");
  assert.ok(afterFirst.mtimeMs >= before.mtimeMs);
  assert.ok((await readFile(recordPath, "utf8")).includes(relation.id));
});
