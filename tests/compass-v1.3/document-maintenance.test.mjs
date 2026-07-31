import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { baselineInput, createFixture } from "../compass-v1/helpers.mjs";

test("确认维护不主动生成文档，下一次查看只重建受影响 section", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ home: fixture.compassHome });
  const auth = await service.run("upsertBaseline", {
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  await service.run("upsertBaseline", {
    cwd: fixture.projectRoot,
    ...baselineInput({
      title: "订单模块负责创建订单",
      content: "订单模块负责创建并保存订单。",
      scope: { modules: ["orders"], paths: ["src/entry.mjs"] },
      evidence: [{ path: "src/entry.mjs" }],
    }),
  });
  const initial = await service.run("projectDocument", { cwd: fixture.projectRoot });
  assert.equal(initial.ok, true);
  const manifestBefore = await readFile(initial.data.manifestPath, "utf8");
  const history = await service.run("recordHistory", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    recordId: auth.data.id,
  });
  const proposed = await service.run("proposeRecordMaintenance", {
    cwd: fixture.projectRoot,
    targetKind: "baseline-fact",
    targetRecordId: auth.data.id,
    action: "revise-record",
    baseRevision: history.data.currentRevision,
    baseFingerprint: history.data.currentFingerprint,
    proposal: {
      title: "认证服务校验访问令牌",
      content: "认证服务只校验访问令牌。",
      scope: auth.data.scope,
      evidence: [{ path: "src/service.mjs" }],
    },
    reasoning: "更新事实表述。",
    source: { type: "exploration", reference: "task:document" },
  });
  const confirmed = await service.run("confirmRecordMaintenance", {
    cwd: fixture.projectRoot,
    id: proposed.data.candidate.id,
  });
  assert.equal(confirmed.ok, true);
  assert.equal(await readFile(initial.data.manifestPath, "utf8"), manifestBefore);

  const viewed = await service.run("projectDocument", {
    cwd: fixture.projectRoot,
    module: "auth",
  });
  assert.equal(viewed.ok, true);
  assert.ok(viewed.data.markdown.includes("认证服务只校验访问令牌"));
  assert.ok(viewed.data.rebuiltSectionIds.includes(viewed.data.sectionId));
  const orders = viewed.data.availableModules.find((item) => item.moduleKey === "orders");
  assert.ok(viewed.data.reusedSectionIds.includes(`module:${orders.moduleId}`));
});
