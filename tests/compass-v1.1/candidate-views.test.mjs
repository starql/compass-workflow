import assert from "node:assert/strict";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { generateProjectMap } from "../../plugins/compass-workflow/core/views.mjs";
import { baselineInput, createFixture, relationInput } from "../compass-v1/helpers.mjs";

function candidateMetadata(reference, proposedAction = "create-candidate") {
  return {
    targetKind: "relation",
    eventType: "verified-relation",
    proposedAction,
    value: {
      futureUseful: true,
      hardToRecompute: true,
      specific: true,
      scoped: true,
    },
    source: { type: "exploration", reference },
  };
}

function relation(id, lifecycle, overrides = {}) {
  const titles = {
    rel_active: "入口调用服务",
    rel_stale: "入口调用链需要复核",
    rel_candidate: "候选入口调用候选服务",
  };
  return {
    id,
    kind: "relation",
    title: titles[id] || "入口调用服务",
    content: titles[id] || "入口调用服务",
    scope: { modules: ["auth"], paths: [] },
    authority: lifecycle === "active" ? "evidence-supported" : "ai-inferred",
    lifecycle,
    evidence: [],
    verification: { status: lifecycle === "needs-review" ? "stale" : "unverified", issues: [] },
    revision: 1,
    relationType: "calls",
    from: { key: "entry", label: "入口", module: "auth" },
    to: { key: "service", label: "服务", module: "auth" },
    ...overrides,
  };
}

test("正式认知优先于命中更具体的候选，拒绝记录不进入普通召回", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const active = await service.upsertBaseline({
    cwd: fixture.projectRoot,
    ...baselineInput({ title: "稳定事实", content: "鉴权由认证服务完成。" }),
  });
  const candidate = await service.upsertRelation({
    cwd: fixture.projectRoot,
    ...relationInput({
      title: "候选调用关系",
      content: "候选调用关系覆盖鉴权 auth 入口。",
      authority: "ai-inferred",
      lifecycle: "needs-review",
      evidence: [],
      candidate: candidateMetadata("event-candidate", "mark-conflict"),
    }),
  });
  const rejected = await service.propose({
    cwd: fixture.projectRoot,
    title: "过期候选经验",
    content: "这条经验已经被拒绝。",
  });
  await service.forget({ cwd: fixture.projectRoot, id: rejected.id });

  const brief = await service.brief({ cwd: fixture.projectRoot, query: "候选 调用 关系 auth" });
  assert.ok(brief.records.some((item) => item.id === candidate.id));
  assert.equal(brief.records[0].id, active.id);
  assert.ok(!brief.records.some((item) => item.id === rejected.id));
});

test("地图保留候选虚线，待复查关系不覆盖同端点的 active 节点", async (t) => {
  const fixture = await createFixture(t);
  const profile = { displayName: "测试项目", coverage: { unknowns: [] } };
  const active = relation("rel_active", "active");
  const stale = relation("rel_stale", "needs-review");
  const candidate = relation("rel_candidate", "candidate", {
    from: { key: "candidate-from", label: "候选入口", module: "auth" },
    to: { key: "candidate-to", label: "候选服务", module: "auth" },
    candidate: candidateMetadata("event-map"),
  });

  const map = await generateProjectMap("prj_1234567890abcdef1234", profile, [], [active, stale, candidate], null, fixture.compassHome);
  assert.match(map.markdown, /调用 · 待确认/);
  assert.match(map.markdown, /stroke-dasharray:5 4/);
  assert.match(map.markdown, /调用 · 待复核/);
  assert.match(map.markdown, /class node_\d+ active/);
  assert.doesNotMatch(map.markdown, /入口\\nauth|服务\\nauth/);
  assert.match(map.path, /项目地图\.md$/);
});

test("候选元数据变化会重建派生地图", async (t) => {
  const fixture = await createFixture(t);
  const profile = { displayName: "测试项目", coverage: { unknowns: [] } };
  const first = relation("rel_candidate", "candidate", { candidate: candidateMetadata("event-one") });
  const initial = await generateProjectMap("prj_abcdef1234567890abcd", profile, [], [first], null, fixture.compassHome);
  assert.equal(initial.reused, false);

  const changed = { ...first, candidate: candidateMetadata("event-two") };
  const rebuilt = await generateProjectMap("prj_abcdef1234567890abcd", profile, [], [changed], null, fixture.compassHome);
  assert.equal(rebuilt.reused, false);
});
