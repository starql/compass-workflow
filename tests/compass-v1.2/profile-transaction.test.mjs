import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { createFixture, readJson } from "../compass-v1/helpers.mjs";

test("普通读取旧 profile 不回写，显式改名保持稳定模块身份", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const project = await service.resolveProject({ cwd: fixture.projectRoot });
  await service.brief({ cwd: fixture.projectRoot, query: "" });
  const profilePath = join(fixture.compassHome, "projects", project.projectId, "profile.json");
  const legacy = {
    schemaVersion: 1,
    projectId: project.projectId,
    displayName: project.displayName,
    summary: "",
    modules: ["auth"],
    coverage: { status: "partial", paths: [], unknowns: [] },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  await (await import("node:fs/promises")).writeFile(profilePath, `${JSON.stringify(legacy)}\n`, { mode: 0o600 });
  const before = await readFile(profilePath, "utf8");
  await service.brief({ cwd: fixture.projectRoot, query: "auth" });
  assert.equal(await readFile(profilePath, "utf8"), before, "普通 brief 不应迁移旧 profile");

  const created = await service.upsertProjectModule({ cwd: fixture.projectRoot, key: "auth", label: "认证" });
  assert.match(created.id, /^mod_/);
  const renamed = await service.upsertProjectModule({
    cwd: fixture.projectRoot, moduleId: created.id, key: "identity", label: "身份",
  });
  assert.equal(renamed.id, created.id);
  assert.ok(renamed.aliases.includes("auth"));
  const profile = await readJson(profilePath);
  assert.equal(profile.modules[0].id, created.id);
  assert.equal((await stat(profilePath)).mode & 0o777, 0o600);
});

test("模块身份冲突返回稳定错误", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const first = await service.upsertProjectModule({ cwd: fixture.projectRoot, key: "auth" });
  await service.upsertProjectModule({
    cwd: fixture.projectRoot,
    key: "billing",
    aliases: ["payments"],
  });
  await assert.rejects(
    service.upsertProjectModule({ cwd: fixture.projectRoot, moduleId: first.id, key: "billing" }),
    (error) => error?.code === "module_identity_conflict",
  );
  await assert.rejects(
    service.upsertProjectModule({
      cwd: fixture.projectRoot,
      moduleId: first.id,
      key: "auth",
      aliases: ["billing"],
    }),
    (error) => error?.code === "module_identity_conflict" && error?.details?.alias === "billing",
  );
  await assert.rejects(
    service.upsertProjectModule({
      cwd: fixture.projectRoot,
      moduleId: first.id,
      key: "auth",
      aliases: ["payments"],
    }),
    (error) => error?.code === "module_identity_conflict" && error?.details?.alias === "payments",
  );
});

test("拒绝冲突候选后关联 conflict 自动退出当前状态", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const common = {
    cwd: fixture.projectRoot,
    targetKind: "experience",
    eventType: "decision",
    scope: { modules: ["auth"], paths: ["src/service.mjs"] },
    source: { type: "exploration", reference: "task" },
    value: { futureUseful: true, hardToRecompute: true, specific: true, scoped: true },
  };
  await service.proposeKnowledge({ ...common, title: "认证策略", content: "使用令牌认证。" });
  const conflicting = await service.proposeKnowledge({ ...common, title: "认证策略", content: "使用会话认证。" });
  assert.equal(conflicting.action, "mark-conflict");
  await service.rejectCandidate({ cwd: fixture.projectRoot, id: conflicting.record.id });
  const view = await service.view({ cwd: fixture.projectRoot, query: "认证策略" });
  assert.equal(view.conflicts[0].status, "resolved");
});
