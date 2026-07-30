import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import {
  baselineInput,
  createFixture,
  listProjectFiles,
  readJson,
  relationInput,
  writeProjectFile,
} from "./helpers.mjs";

const relationTypes = [
  "contains",
  "depends-on",
  "calls",
  "reads",
  "writes",
  "triggers",
  "transitions-to",
  "verifies",
  "explains",
];

function getMapMarkdown(result) {
  if (typeof result === "string") return result;
  return result?.markdown || result?.content || "";
}

test("关系类型、端点和证据路径遵守最小数据契约", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });

  for (const relationType of relationTypes) {
    const record = await service.upsertRelation({
      cwd: fixture.projectRoot,
      ...relationInput({
        relationType,
        title: `${relationType} 关系`,
      }),
    });
    assert.equal(record.kind, "relation");
    assert.equal(record.relationType, relationType);
    assert.equal(record.lifecycle, "active");
  }

  const first = await service.upsertRelation({
    cwd: fixture.projectRoot,
    ...relationInput(),
  });
  const repeated = await service.upsertRelation({
    cwd: fixture.projectRoot,
    ...relationInput(),
  });
  assert.equal(repeated.id, first.id, "同一关系重复探查时应更新已有记录");
  assert.equal(repeated.revision, first.revision + 1);

  await assert.rejects(
    service.upsertRelation({
      cwd: fixture.projectRoot,
      ...relationInput({ relationType: "imports-magically" }),
    }),
    (error) => error?.code === "invalid_input",
  );

  await assert.rejects(
    service.upsertRelation({
      cwd: fixture.projectRoot,
      ...relationInput({ from: { key: "login-entry", module: "auth" } }),
    }),
    (error) => error?.code === "invalid_input",
  );

  await assert.rejects(
    service.upsertRelation({
      cwd: fixture.projectRoot,
      ...relationInput({ evidence: [{ path: "../outside.mjs" }] }),
    }),
    (error) => error?.code === "invalid_input",
  );
});

test("真实文件变化驱动关系失效、地图重建、重新确认和后续召回", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const project = await service.resolveProject({ cwd: fixture.projectRoot });
  const originalProjectFiles = await listProjectFiles(fixture.projectRoot);

  const fact = await service.upsertBaseline({
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  const relation = await service.upsertRelation({
    cwd: fixture.projectRoot,
    ...relationInput(),
  });

  assert.match(fact.evidence[0].fileHash, /^sha256:[a-f0-9]{64}$/);
  assert.match(relation.evidence[0].fileHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(typeof relation.evidence[0].dirty, "boolean");
  assert.ok("gitCommit" in relation.evidence[0]);

  const viewsDir = join(
    fixture.compassHome,
    "projects",
    project.projectId,
    "derived",
    "views",
  );
  const markdownPath = join(viewsDir, "module-auth.md");
  const metadataPath = join(viewsDir, "module-auth.json");

  const firstMap = await service.projectMap({
    cwd: fixture.projectRoot,
    module: "auth",
  });
  const firstMarkdown = getMapMarkdown(firstMap);
  assert.match(firstMarkdown, /```mermaid[\s\S]*flowchart LR/);
  assert.match(firstMarkdown, /calls/);
  assert.ok(firstMarkdown.includes(fact.id), "地图应列出事实记录 ID");
  assert.ok(firstMarkdown.includes(relation.id), "地图应列出关系记录 ID");
  assert.match(firstMarkdown, /src\/(?:entry|service)\.mjs/);
  assert.equal(await readFile(markdownPath, "utf8"), firstMarkdown);

  const brief = await service.brief({
    cwd: fixture.projectRoot,
    query: "auth 登录",
  });
  assert.ok(
    brief.records.some((record) => record.id === relation.id && record.kind === "relation"),
    "brief 应召回与当前模块相关的关系",
  );

  const firstMetadata = await readJson(metadataPath);
  const firstMarkdownStat = await stat(markdownPath);
  await new Promise((resolve) => setTimeout(resolve, 30));
  const cachedMap = await service.projectMap({
    cwd: fixture.projectRoot,
    module: "auth",
  });
  const cachedMetadata = await readJson(metadataPath);
  const cachedMarkdownStat = await stat(markdownPath);
  assert.equal(getMapMarkdown(cachedMap), firstMarkdown);
  assert.equal(cachedMetadata.sourceFingerprint, firstMetadata.sourceFingerprint);
  assert.equal(cachedMetadata.generatedAt, firstMetadata.generatedAt);
  assert.equal(cachedMarkdownStat.mtimeMs, firstMarkdownStat.mtimeMs);

  await writeProjectFile(
    fixture.compassHome,
    join("projects", project.projectId, "derived", "views", "module-auth.json"),
    "{ invalid",
  );
  const rebuiltMap = await service.projectMap({
    cwd: fixture.projectRoot,
    module: "auth",
  });
  assert.equal(rebuiltMap.reused, false, "派生元数据损坏时应从权威记录重建");
  assert.equal((await readJson(metadataPath)).viewId, "module-auth");

  await writeProjectFile(
    fixture.projectRoot,
    "src/entry.mjs",
    [
      'import { authenticate } from "./service.mjs";',
      "export const login = async (credentials) => authenticate(credentials);",
      "",
    ].join("\n"),
  );

  await service.reviewStale({ cwd: fixture.projectRoot });
  const staleRelations = await service.searchRelations({
    cwd: fixture.projectRoot,
    module: "auth",
  });
  const staleRelation = staleRelations.find((record) => record.id === relation.id);
  assert.equal(staleRelation.lifecycle, "needs-review");
  assert.equal(staleRelation.verification.status, "stale");
  assert.ok(
    staleRelation.verification.issues.some(
      (issue) => issue.type === "content-changed" && issue.path === "src/entry.mjs",
    ),
  );

  const staleMap = await service.projectMap({
    cwd: fixture.projectRoot,
    module: "auth",
  });
  const staleMarkdown = getMapMarkdown(staleMap);
  assert.ok(staleMarkdown.includes(relation.id));
  assert.match(staleMarkdown, /needs-review|待复查/);

  const refreshedRelation = await service.upsertRelation({
    cwd: fixture.projectRoot,
    ...relationInput({ id: relation.id }),
  });
  assert.equal(refreshedRelation.id, relation.id);
  assert.equal(refreshedRelation.lifecycle, "active");
  assert.equal(refreshedRelation.verification.status, "verified");
  assert.notEqual(
    refreshedRelation.evidence[0].fileHash,
    relation.evidence[0].fileHash,
    "显式重新探查应刷新证据快照",
  );

  const restoredMap = await service.projectMap({
    cwd: fixture.projectRoot,
    module: "auth",
  });
  const restoredMarkdown = getMapMarkdown(restoredMap);
  assert.ok(restoredMarkdown.includes(relation.id));
  assert.match(restoredMarkdown, /active|当前|有效/);

  assert.deepEqual(await listProjectFiles(fixture.projectRoot), originalProjectFiles);
});

test("历史罗盘文档不会触发门禁或参与当前运行时", async (t) => {
  const fixture = await createFixture(t, {
    "docs/compass/baselines/历史基线.md": "# 历史基线\n",
    "docs/能力基线/旧模块.md": "# 旧模块\n",
    "docs/superpowers/plans/旧计划.md": "# 旧计划\n",
  });
  const service = new CompassService({ env: fixture.env });

  const brief = await service.run("brief", {
    cwd: fixture.projectRoot,
    query: "历史",
  });
  assert.equal(brief.ok, true);
  assert.deepEqual(brief.data.records, []);

  const view = await service.run("view", {
    cwd: fixture.projectRoot,
    query: "",
  });
  assert.equal(view.ok, true);
  assert.deepEqual(view.data.baseline, []);
  assert.deepEqual(view.data.relations, []);
});
