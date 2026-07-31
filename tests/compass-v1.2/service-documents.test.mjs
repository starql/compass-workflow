import assert from "node:assert/strict";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { withProjectStateLock } from "../../plugins/compass-workflow/core/profile.mjs";
import {
  baselineInput,
  createFixture,
  listProjectFiles,
  relationInput,
} from "../compass-v1/helpers.mjs";

test("真实记录形成 brief 提示、总览和可导航模块页", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const originalFiles = await listProjectFiles(fixture.projectRoot);

  const fact = await service.upsertBaseline({
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  await service.upsertRelation({
    cwd: fixture.projectRoot,
    ...relationInput(),
  });
  await service.updateCoverage({
    cwd: fixture.projectRoot,
    observedPaths: ["src"],
    unknowns: [{
      content: "尚未确认 token 刷新失败路径",
      modules: ["auth"],
      paths: ["src"],
    }],
  });

  const brief = await service.brief({ cwd: fixture.projectRoot, query: "auth token" });
  assert.equal(brief.documentHints[0].moduleKey, "auth");

  const overview = await service.projectDocument({ cwd: fixture.projectRoot });
  assert.equal(overview.sectionId, "overview");
  assert.match(overview.markdown, /项目认知总览/);
  assert.match(overview.markdown, /历史观察范围/);
  assert.equal(overview.suggestedCall.arguments.module, "auth");

  const modulePage = await service.projectDocument({
    cwd: fixture.projectRoot,
    module: "auth",
  });
  assert.match(modulePage.sectionId, /^module:mod_/);
  assert.match(modulePage.markdown, /当前事实/);
  assert.match(modulePage.markdown, /负责校验登录令牌/);
  assert.ok(modulePage.reusedSectionIds.includes("overview"));

  await service.upsertBaseline({
    cwd: fixture.projectRoot,
    ...baselineInput({
      id: fact.id,
      content: "auth 模块的认证服务负责校验登录令牌，并拒绝过期令牌。",
    }),
  });
  const changed = await service.projectDocument({ cwd: fixture.projectRoot, module: "auth" });
  assert.deepEqual(changed.rebuiltSectionIds, [modulePage.sectionId]);
  assert.ok(changed.reusedSectionIds.includes("overview"));
  assert.match(changed.markdown, /拒绝过期令牌/);
  assert.deepEqual(await listProjectFiles(fixture.projectRoot), originalFiles);
});

test("模块显式改名保持 ID，canonical key 和旧 alias 都可定位", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  await service.upsertBaseline({ cwd: fixture.projectRoot, ...baselineInput() });
  const before = await service.projectDocument({ cwd: fixture.projectRoot, module: "auth" });

  const renamed = await service.upsertProjectModule({
    cwd: fixture.projectRoot,
    moduleId: before.module.moduleId,
    key: "identity",
    label: "Identity",
  });
  assert.equal(renamed.id, before.module.moduleId);

  const byNewKey = await service.projectDocument({ cwd: fixture.projectRoot, module: "identity" });
  const byAlias = await service.projectDocument({ cwd: fixture.projectRoot, module: "auth" });
  assert.equal(byNewKey.module.moduleId, before.module.moduleId);
  assert.equal(byAlias.module.moduleId, before.module.moduleId);
  assert.equal(byNewKey.module.moduleKey, "identity");
});

test("文档构建与权威写入共享 project state lock", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const project = await service.resolveProject({ cwd: fixture.projectRoot });
  await service.brief({ cwd: fixture.projectRoot });

  await withProjectStateLock(project.projectId, fixture.compassHome, async () => {
    const document = await service.run("projectDocument", { cwd: fixture.projectRoot });
    const mutation = await service.run("upsertBaseline", {
      cwd: fixture.projectRoot,
      ...baselineInput(),
    });
    assert.equal(document.error.code, "store_busy");
    assert.equal(mutation.error.code, "store_busy");
  });
});
