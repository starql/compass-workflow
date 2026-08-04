import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { persistProjectDocuments } from "../../plugins/compass-workflow/core/document-store.mjs";
import {
  planProjectDocuments,
  renderModuleDocument,
  renderProjectOverview,
} from "../../plugins/compass-workflow/core/documents.mjs";

const fixturePath = fileURLToPath(new URL("../fixtures/compass-v1.2/progressive-documents/cognitive-model.json", import.meta.url));
const model = JSON.parse(await readFile(fixturePath, "utf8"));

test("项目总览渲染模块骨架、状态边界、观察免责声明和导航", () => {
  const markdown = renderProjectOverview(model);

  assert.match(markdown, /^# 罗盘 "测试" 项目 项目认知总览/m);
  assert.match(markdown, /```mermaid[\s\S]*flowchart LR/);
  assert.match(markdown, /调用 · 当前/);
  assert.match(markdown, /历史观察范围，不代表当前仍已验证，也不代表项目覆盖完整/);
  assert.match(markdown, /查看 \[认证\]\(模块认知\/认证\.md\)模块认知/);
  assert.doesNotMatch(markdown.slice(0, markdown.indexOf("## 来源索引")), /base_auth|mod_auth|mem_auth|rel_auth/);
  assert.match(markdown, /\\\| 校验/);
});

test("模块页严格分区，候选和待复核不会混入当前事实", () => {
  const markdown = renderModuleDocument(model, "auth");
  const currentFacts = markdown.slice(markdown.indexOf("## 当前事实"), markdown.indexOf("## 关系视图"));

  assert.match(markdown, /# 认证 模块认知/);
  assert.match(currentFacts, /登录入口/);
  assert.doesNotMatch(currentFacts, /候选 经验|旧认证结论|base_auth/);
  assert.match(markdown, /## 待确认认知[\s\S]*候选 经验/);
  assert.match(markdown, /## 待复核与冲突[\s\S]*旧认证结论/);
  assert.match(markdown, /尚未确认刷新令牌的失败路径 \\\| 需要复核/);
  assert.match(markdown, /## 技术索引[\s\S]*`base_auth`/);
});

test("渲染规划只输出相对 section，并保持稳定顺序", () => {
  const sections = planProjectDocuments(model);

  assert.deepEqual(sections.map((section) => section.sectionId), ["overview", "module:mod_auth", "module:mod_billing"]);
  assert.deepEqual(sections.map((section) => section.outputPath), ["项目认知总览.md", "模块认知/认证.md", "模块认知/账单.md"]);
  assert.ok(sections.every((section) => !section.outputPath.startsWith("/") && !section.outputPath.includes("..")));
  assert.ok(sections[1].sourceKeys.includes("record:base_auth"));
  assert.ok(sections[1].sourceKeys.includes("unknown:unknown_auth_refresh"));
});

test("未知模块不会静默渲染为空页", () => {
  assert.throws(() => renderModuleDocument(model, "missing"), (error) => error?.code === "record_not_found");
});

test("未渲染元数据保持复用，正文与生命周期按影响范围重建", async () => {
  const home = await mkdtemp(join(tmpdir(), "compass-v12-projection-"));
  const projectId = "prj_0123456789abcdef0123";
  await persistProjectDocuments(projectId, planProjectDocuments(model), home);

  const metadataChanged = structuredClone(model);
  const metadataAuth = metadataChanged.modules.find((module) => module.moduleId === "mod_auth");
  metadataAuth.records.find((record) => record.id === "base_auth").evidence[0].line = 42;
  const metadataResult = await persistProjectDocuments(
    projectId,
    planProjectDocuments(metadataChanged),
    home,
  );
  assert.deepEqual(metadataResult.rebuiltSectionIds, []);
  assert.deepEqual(metadataResult.reusedSectionIds, ["module:mod_auth", "module:mod_billing", "overview"]);

  const relationTypeChanged = structuredClone(metadataChanged);
  const relationAuth = relationTypeChanged.modules.find((module) => module.moduleId === "mod_auth");
  relationAuth.relations.find((relation) => relation.id === "rel_auth_billing").relationType = "depends-on";
  const relationResult = await persistProjectDocuments(
    projectId,
    planProjectDocuments(relationTypeChanged),
    home,
  );
  assert.deepEqual(relationResult.rebuiltSectionIds, ["module:mod_auth", "module:mod_billing", "overview"]);
  assert.deepEqual(relationResult.reusedSectionIds, []);

  const contentChanged = structuredClone(relationTypeChanged);
  const auth = contentChanged.modules.find((module) => module.moduleId === "mod_auth");
  auth.records.find((record) => record.id === "base_auth").content = "入口负责认证与会话续期。";
  const contentResult = await persistProjectDocuments(
    projectId,
    planProjectDocuments(contentChanged),
    home,
  );
  assert.deepEqual(contentResult.rebuiltSectionIds, ["module:mod_auth"]);
  assert.deepEqual(contentResult.reusedSectionIds, ["module:mod_billing", "overview"]);

  const lifecycleChanged = structuredClone(contentChanged);
  const lifecycleAuth = lifecycleChanged.modules.find((module) => module.moduleId === "mod_auth");
  lifecycleAuth.records.find((record) => record.id === "base_auth").lifecycle = "needs-review";
  lifecycleAuth.states.active = 0;
  lifecycleAuth.states.needsReview = 2;
  const lifecycleResult = await persistProjectDocuments(
    projectId,
    planProjectDocuments(lifecycleChanged),
    home,
  );
  assert.deepEqual(lifecycleResult.rebuiltSectionIds, ["module:mod_auth", "overview"]);
  assert.deepEqual(lifecycleResult.reusedSectionIds, ["module:mod_billing"]);
});
