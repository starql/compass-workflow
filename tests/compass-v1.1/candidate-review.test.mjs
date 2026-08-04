import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { createFixture } from "../compass-v1/helpers.mjs";

function proposal(overrides = {}) {
  return {
    targetKind: "experience",
    eventType: "root-cause",
    title: "认证模块禁止隐式刷新令牌",
    content: "认证模块只接受调用方显式提供的令牌，不执行隐式刷新。",
    scope: {
      modules: ["auth"],
      paths: ["src/auth.mjs"],
    },
    evidence: [],
    source: {
      type: "exploration",
      reference: "candidate-review-task",
    },
    value: {
      futureUseful: true,
      hardToRecompute: true,
      specific: true,
      scoped: true,
    },
    ...overrides,
  };
}

async function createSecondProject(fixture) {
  const root = join(fixture.fixtureRoot, "second-project");
  await mkdir(join(root, "src"), { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["config", "user.email", "compass-test@example.com"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Compass Test"], { cwd: root });
  execFileSync("git", ["commit", "--allow-empty", "-qm", "test: 初始化第二个临时项目"], { cwd: root });
  return root;
}

test("提议持久化到现有目录，列出候选时按项目隔离", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const first = await service.proposeKnowledge({ cwd: fixture.projectRoot, ...proposal() });
  const listed = await service.listCandidates({ cwd: fixture.projectRoot });

  assert.equal(first.action, "create-candidate");
  assert.equal(first.record.lifecycle, "candidate");
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, first.record.id);

  const secondRoot = await createSecondProject(fixture);
  assert.deepEqual(await service.listCandidates({ cwd: secondRoot }), []);
});

test("确认经验候选转为 user-confirmed/active，重复确认保持稳定", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const proposed = await service.proposeKnowledge({ cwd: fixture.projectRoot, ...proposal() });

  const confirmed = await service.confirmCandidate({ cwd: fixture.projectRoot, id: proposed.record.id });
  const repeated = await service.confirmCandidate({ cwd: fixture.projectRoot, id: proposed.record.id });

  assert.equal(confirmed.authority, "user-confirmed");
  assert.equal(confirmed.lifecycle, "active");
  assert.equal("candidate" in confirmed, false);
  assert.deepEqual(repeated, confirmed);
  assert.deepEqual(await service.listCandidates({ cwd: fixture.projectRoot }), []);
});

test("事实和关系只有有效证据才能自动沉淀", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const factWithoutEvidence = await service.proposeKnowledge({
    cwd: fixture.projectRoot,
    ...proposal({
      targetKind: "baseline-fact",
      eventType: "verified-fact",
      title: "认证服务校验令牌",
      content: "认证服务在 src/service.mjs 中校验令牌。",
    }),
  });
  await assert.rejects(
    service.confirmCandidate({ cwd: fixture.projectRoot, id: factWithoutEvidence.record.id }),
    (error) => error?.code === "invalid_input",
  );

  const fact = await service.proposeKnowledge({
    cwd: fixture.projectRoot,
    ...proposal({
      targetKind: "baseline-fact",
      eventType: "verified-fact",
      title: "认证服务校验令牌",
      content: "认证服务在 src/service.mjs 中校验令牌。",
      evidence: [{ path: "src/service.mjs" }],
      source: { type: "exploration", reference: "candidate-fact-evidence" },
    }),
  });
  const relation = await service.proposeKnowledge({
    cwd: fixture.projectRoot,
    ...proposal({
      targetKind: "relation",
      eventType: "verified-relation",
      title: "登录入口调用认证服务",
      content: "登录入口通过 authenticate 调用认证服务。",
      evidence: [{ path: "src/entry.mjs" }],
      source: { type: "exploration", reference: "candidate-relation-evidence" },
      relationType: "calls",
      from: { key: "login-entry", label: "登录入口", module: "auth", path: "src/entry.mjs" },
      to: { key: "auth-service", label: "认证服务", module: "auth", path: "src/service.mjs" },
    }),
  });

  const confirmedFact = await service.confirmCandidate({ cwd: fixture.projectRoot, id: fact.record.id });
  const confirmedRelation = await service.confirmCandidate({ cwd: fixture.projectRoot, id: relation.record.id });
  assert.deepEqual(fact.settlement, { mode: "automatic", status: "active", reasonCode: "verified-evidence" });
  assert.deepEqual(relation.settlement, { mode: "automatic", status: "active", reasonCode: "verified-evidence" });
  assert.deepEqual(
    [confirmedFact.authority, confirmedFact.lifecycle, "candidate" in confirmedFact],
    ["evidence-supported", "active", false],
  );
  assert.deepEqual(
    [confirmedRelation.authority, confirmedRelation.lifecycle, "candidate" in confirmedRelation],
    ["evidence-supported", "active", false],
  );
});

test("冲突候选保持 needs-review，不能被静默确认", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  await service.remember({
    cwd: fixture.projectRoot,
    title: "认证模块禁止隐式刷新令牌",
    content: "认证模块会在令牌过期时自动刷新。",
    scope: proposal().scope,
  });
  const proposed = await service.proposeKnowledge({ cwd: fixture.projectRoot, ...proposal() });

  assert.equal(proposed.action, "mark-conflict");
  assert.equal(proposed.record.lifecycle, "needs-review");
  await assert.rejects(
    service.confirmCandidate({ cwd: fixture.projectRoot, id: proposed.record.id }),
    (error) => error?.code === "conflict_detected",
  );
  assert.equal((await service.listCandidates({ cwd: fixture.projectRoot }))[0].lifecycle, "needs-review");
});

test("拒绝候选是软拒绝，重复拒绝稳定且 run 继续返回失败开放信封", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const proposed = await service.proposeKnowledge({ cwd: fixture.projectRoot, ...proposal() });

  const rejected = await service.rejectCandidate({ cwd: fixture.projectRoot, id: proposed.record.id });
  const repeated = await service.rejectCandidate({ cwd: fixture.projectRoot, id: proposed.record.id });
  const missing = await service.run("confirmCandidate", { cwd: fixture.projectRoot, id: "mem_missing" });

  assert.equal(rejected.lifecycle, "rejected");
  assert.equal("candidate" in rejected, false);
  assert.deepEqual(repeated, rejected);
  assert.deepEqual(await service.listCandidates({ cwd: fixture.projectRoot }), []);
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "record_not_found");
});
