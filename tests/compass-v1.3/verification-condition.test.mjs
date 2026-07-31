import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CompassService } from "../../plugins/compass-workflow/core/service.mjs";
import { verifyEvidenceSnapshots } from "../../plugins/compass-workflow/core/evidence.mjs";
import { baselineInput, createFixture, writeProjectFile } from "../compass-v1/helpers.mjs";

test("证据变化写入机器可读 verification 条件，恢复后仍需人工确认", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  const original = await readFile(`${fixture.projectRoot}/src/service.mjs`, "utf8");
  const record = await service.upsertBaseline({ cwd: fixture.projectRoot, ...baselineInput() });

  assert.equal(record.verification.status, "verified");
  assert.equal(record.verification.reason, "EvidenceMatches");
  assert.equal(record.verification.observedRevision, 1);
  assert.match(record.verification.observedEvidenceFingerprint, /^sha256:[a-f0-9]{64}$/);

  await writeProjectFile(fixture.projectRoot, "src/service.mjs", "export const changed = true;\n");
  const stale = await service.verifyBaseline({ cwd: fixture.projectRoot, id: record.id });
  assert.equal(stale.lifecycle, "needs-review");
  assert.equal(stale.verification.status, "stale");
  assert.equal(stale.verification.reason, "FileHashChanged");
  assert.equal(stale.verification.observedRevision, record.revision);
  assert.ok(stale.verification.lastTransitionAt);

  const repeated = await service.verifyBaseline({ cwd: fixture.projectRoot, id: record.id });
  assert.equal(repeated.updatedAt, stale.updatedAt, "相同语义的重复检查不应写入 current head");

  await writeProjectFile(fixture.projectRoot, "src/service.mjs", original);
  const recovered = await service.verifyBaseline({ cwd: fixture.projectRoot, id: record.id });
  assert.equal(recovered.lifecycle, "needs-review");
  assert.equal(recovered.verification.status, "stale");
  assert.equal(recovered.verification.reason, "RequiresReconfirmation");
  assert.equal(recovered.verification.requiresReconfirmation, true);
});

test("缺失与暂时不可读证据分别形成可判定状态", async (t) => {
  const fixture = await createFixture(t);
  const missing = await verifyEvidenceSnapshots(fixture.projectRoot, [{
    path: "src/missing.mjs",
    fileHash: "sha256:missing",
  }], { observedRevision: 4 });
  assert.equal(missing.status, "stale");
  assert.equal(missing.reason, "FileMissing");
  assert.equal(missing.observedRevision, 4);
  assert.match(missing.observedEvidenceFingerprint, /^sha256:[a-f0-9]{64}$/);
});

test("direct upsert 不能写入 Core 管理的历史字段", async (t) => {
  const fixture = await createFixture(t);
  const service = new CompassService({ env: fixture.env });
  for (const field of ["revision", "createdAt", "history"]) {
    await assert.rejects(
      service.upsertBaseline({
        cwd: fixture.projectRoot,
        ...baselineInput({ [field]: field === "history" ? { managed: true, complete: true, earliestAvailableRevision: 1 } : 1 }),
      }),
      (error) => error?.code === "invalid_input",
    );
  }
});
