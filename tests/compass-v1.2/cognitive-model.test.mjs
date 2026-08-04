import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCognitiveModel,
  canonicalJson,
  getAffectedModuleIds,
  isCrossModuleRelation,
  normalizeModuleRegistry,
} from "../../plugins/compass-workflow/core/cognitive-model.mjs";
import { humanizeModuleKey, moduleDisplayLabel } from "../../plugins/compass-workflow/core/presentation.mjs";

function profile() {
  return {
    projectId: "prj_cognitive",
    displayName: "认知测试",
    summary: "由测试记录派生。",
    createdAt: "2026-01-01T00:00:00.000Z",
    modules: [
      { id: "mod_auth", key: "auth", label: "认证", aliases: ["authentication"] },
      { id: "mod_billing", key: "billing", label: "计费", aliases: [] },
      { id: "mod_shared", key: "shared", label: "共享", aliases: [] },
    ],
    coverage: {
      paths: ["src/auth", "src/billing"],
      unknowns: [{ id: "unknown_auth_billing", content: "失败分支未探查", modules: ["billing", "auth"], paths: ["src/auth"] }],
    },
  };
}

function fact(id, lifecycle, modules = ["auth"]) {
  return {
    id,
    kind: "baseline-fact",
    title: id,
    content: id,
    lifecycle,
    evidence: [{ path: `src/${id}.mjs`, snapshot: { b: 2, a: 1 } }],
    scope: { modules, paths: [] },
  };
}

function relation(id, fromModule, toModule, scope = ["shared"]) {
  return {
    id,
    kind: "relation",
    title: id,
    content: id,
    lifecycle: "active",
    relationType: "calls",
    scope: { modules: scope, paths: [] },
    evidence: [],
    from: { key: `${id}-from`, label: "来源", module: fromModule },
    to: { key: `${id}-to`, label: "目标", module: toModule },
  };
}

test("模型对数组和嵌套对象键顺序保持确定性，并按身份别名归并", () => {
  const first = buildCognitiveModel({
    project: { projectId: "prj_cognitive", displayName: "认知测试" },
    profile: profile(),
    baseline: [fact("base_b", "candidate", ["authentication"]), fact("base_a", "active")],
    relations: [relation("rel_cross", "auth", "billing")],
  });
  const changed = profile();
  changed.modules.reverse();
  changed.coverage.paths.reverse();
  changed.coverage.unknowns[0].modules.reverse();
  const second = buildCognitiveModel({
    project: { displayName: "认知测试", projectId: "prj_cognitive" },
    profile: changed,
    baseline: [fact("base_a", "active"), fact("base_b", "candidate", ["authentication"])],
    relations: [relation("rel_cross", "auth", "billing")],
  });

  assert.equal(canonicalJson(first), canonicalJson(second));
  const auth = first.modules.find((module) => module.moduleId === "mod_auth");
  assert.deepEqual(auth.records.map((record) => record.id), ["base_a", "base_b"]);
  assert.equal(auth.states.active, 2);
  assert.equal(auth.states.candidate, 1);
});

test("跨模块只看两个 endpoint，关系归属却取 scope 和 endpoint 并集", () => {
  const currentProfile = profile();
  const cross = relation("rel_cross", "auth", "billing");
  const singleEndpoint = relation("rel_single", "auth", undefined, ["billing"]);
  assert.equal(isCrossModuleRelation(cross, currentProfile), true);
  assert.equal(isCrossModuleRelation(singleEndpoint, currentProfile), false);
  assert.deepEqual(getAffectedModuleIds(cross, currentProfile), ["mod_auth", "mod_billing", "mod_shared"]);

  const model = buildCognitiveModel({ profile: currentProfile, relations: [cross, singleEndpoint] });
  for (const moduleId of ["mod_auth", "mod_billing", "mod_shared"]) {
    assert.ok(model.modules.find((module) => module.moduleId === moduleId).relations.some((item) => item.id === "rel_cross"));
  }
});

test("只显示 effective-open conflict，项目级记录不丢失", () => {
  const active = fact("base_active", "active");
  const candidate = fact("base_candidate", "candidate", ["billing"]);
  const rejected = fact("base_rejected", "rejected");
  const projectLevel = fact("mem_project", "active", []);
  const model = buildCognitiveModel({
    profile: profile(),
    baseline: [active, candidate, rejected],
    memories: [projectLevel],
    conflicts: [
      { id: "conf_open", status: "open", recordIds: ["base_active", "base_candidate"] },
      { id: "conf_resolved", status: "resolved", recordIds: ["base_active", "base_candidate"] },
      { id: "conf_stale", status: "open", recordIds: ["base_active", "base_rejected"] },
    ],
  });
  assert.deepEqual(model.conflicts.map((item) => item.id), ["conf_open"]);
  assert.deepEqual(model.projectRecords.map((item) => item.id), ["mem_project"]);
  assert.ok(!model.projectRecords.some((item) => item.id === "base_rejected"));
  assert.equal(model.modules.find((module) => module.moduleId === "mod_auth").states.conflicts, 1);
});

test("candidate-only、unknown-only 和 legacy 模块均保持可派生且不使用当前时间", () => {
  const registry = normalizeModuleRegistry({ modules: ["Legacy Module"] });
  assert.deepEqual(registry[0].createdAt, null);
  assert.deepEqual(registry[0].updatedAt, null);
  const currentProfile = {
    modules: ["candidate", "unknown"],
    coverage: { paths: [], unknowns: [{ id: "unknown_all", content: "未知", modules: ["unknown", "candidate", "legacy module"] }] },
  };
  const model = buildCognitiveModel({
    profile: currentProfile,
    memories: [fact("mem_candidate", "candidate", ["candidate"])],
  });
  const candidateModule = model.modules.find((module) => module.moduleKey === "candidate");
  const unknownModule = model.modules.find((module) => module.moduleKey === "unknown");
  const legacyModule = model.modules.find((module) => module.moduleKey === "legacy module");
  assert.equal(candidateModule.candidateOnly, true);
  assert.equal(unknownModule.unknownOnly, true);
  assert.deepEqual(legacyModule.unknowns.map((item) => item.id), ["unknown_all"]);
});

test("内部模块键只负责定位，展示优先使用关系中已观察到的中文名称", () => {
  const currentProfile = {
    modules: [{ id: "mod_sync", key: "backend/sp-api-sync", label: "backend/sp-api-sync", aliases: [] }],
    coverage: { paths: [], unknowns: [] },
  };
  const model = buildCognitiveModel({
    profile: currentProfile,
    relations: [{
      ...relation("rel_sync", "backend/sp-api-sync", "backend/sp-api-sync", ["backend/sp-api-sync"]),
      from: { key: "publisher", label: "商品发布服务", module: "backend/sp-api-sync" },
      to: { key: "synchronizer", label: "状态同步服务", module: "backend/sp-api-sync" },
    }],
  });
  const module = model.modules.find((item) => item.moduleId === "mod_sync");

  assert.equal(module.moduleKey, "backend/sp-api-sync");
  assert.equal(moduleDisplayLabel(module), "商品发布服务");
  assert.equal(humanizeModuleKey("backend/seller-accounts"), "后端 · 卖家 · 账号");
});
