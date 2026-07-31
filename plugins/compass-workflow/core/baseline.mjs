import { randomUUID } from "node:crypto";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { SCHEMA_VERSION } from "./constants.mjs";
import { CompassError } from "./errors.mjs";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import { projectDir } from "./paths.mjs";
import { canonicalJson } from "./profile.mjs";
import { assertSafeContent } from "./privacy.mjs";
import { matchesRecordQuery } from "./query.mjs";
import { validateRecord } from "./record-schema.mjs";
import {
  captureEvidenceSnapshots,
  refreshEvidenceGitMetadata,
  verifyEvidenceSnapshots,
} from "./evidence.mjs";
import {
  allocateNextRevision,
  createInitialRevisionSnapshot,
  ensureBaseSnapshot,
  withHistoryMetadata,
  writeRevisionSnapshot,
} from "./revision-store.mjs";

function assertNoManagedFields(input) {
  for (const field of ["revision", "createdAt", "history"]) {
    if (Object.hasOwn(input, field)) {
      throw new CompassError("invalid_input", `基线事实的 ${field} 由 Core 管理。`);
    }
  }
}

function recordPath(projectId, id, home) {
  return join(projectDir(projectId, home), "baseline", `${id}.json`);
}

async function readExisting(projectId, id, home) {
  if (!id) return null;
  try {
    return await readJson(recordPath(projectId, id, home));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function assertExpectedRevision(input, existing) {
  if (input.expectedRevision === undefined) return;
  if (input.expectedRevision !== existing?.revision) {
    throw new CompassError("revision_conflict", "基线事实 revision 已变化。", {
      targetRecordId: input.id,
      expectedRevision: input.expectedRevision,
      actualRevision: existing?.revision ?? null,
    });
  }
}

export async function upsertBaselineFact(projectId, input, root, home) {
  if (!input?.title || !input?.content) throw new CompassError("invalid_input", "基线事实需要 title 和 content。");
  assertNoManagedFields(input);
  assertSafeContent(input);
  if (input.id && !/^[A-Za-z0-9_-]+$/.test(input.id)) throw new CompassError("invalid_input", "基线事实 ID 无效。");
  const existing = await readExisting(projectId, input.id, home);
  assertExpectedRevision(input, existing);
  const evidence = await captureEvidenceSnapshots(root, input.evidence ?? existing?.evidence ?? []);
  const authority = input.authority || existing?.authority || (evidence.length ? "evidence-supported" : "ai-inferred");
  const lifecycle = input.lifecycle || (authority === "ai-inferred" ? "candidate" : "active");
  if (lifecycle !== "candidate" && !input.candidate && !evidence.length) {
    throw new CompassError("invalid_input", "正式基线事实必须包含证据。");
  }
  const formal = !input.candidate && lifecycle !== "candidate";
  const existingFormal = existing && !existing.candidate && existing.lifecycle !== "candidate";
  if (existingFormal) await ensureBaseSnapshot(projectId, "baseline-fact", existing, home);
  const revision = existing
    ? formal
      ? (await allocateNextRevision(projectId, "baseline-fact", existing, home)).nextRevision
      : (existing.revision || 0) + 1
    : 1;
  const now = new Date().toISOString();
  const defaultVerification = evidence.length
    ? await verifyEvidenceSnapshots(root, evidence, { observedRevision: revision })
    : {
        status: "unverified",
        reason: "NoEvidence",
        message: "记录没有可验证的文件证据。",
        observedRevision: revision,
        observedEvidenceFingerprint: null,
        requiresReconfirmation: false,
        verifiedAt: null,
        lastTransitionAt: now,
        issues: [],
      };
  let record = validateRecord({
    schemaVersion: SCHEMA_VERSION,
    id: input.id || `base_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
    projectId,
    kind: "baseline-fact",
    title: input.title,
    content: input.content,
    scope: input.scope || existing?.scope || { modules: [], paths: [] },
    authority,
    lifecycle,
    evidence,
    provenance: input.provenance || existing?.provenance || [],
    verification: input.verification || defaultVerification,
    sensitivity: "normal",
    revision,
    supersedes: input.supersedes || existing?.supersedes || [],
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    ...(input.candidate ? { candidate: input.candidate } : {}),
  });
  const dir = join(projectDir(projectId, home), "baseline");
  await mkdir(dir, { recursive: true });
  if (formal && !existing) {
    record = (await createInitialRevisionSnapshot(
      projectId,
      "baseline-fact",
      record,
      { action: "create-record" },
      home,
    )).record;
  } else if (formal && existingFormal) {
    record = withHistoryMetadata(record, {
      complete: existing.history?.managed === true ? existing.history.complete : false,
      earliestAvailableRevision: existing.history?.managed === true
        ? existing.history.earliestAvailableRevision
        : existing.revision,
    });
    validateRecord(record);
    await writeRevisionSnapshot(
      projectId,
      "baseline-fact",
      record,
      existing.revision,
      { action: "direct-update" },
      home,
    );
  } else if (formal && existing) {
    record = withHistoryMetadata(record, {
      complete: true,
      earliestAvailableRevision: revision,
    });
    validateRecord(record);
    await writeRevisionSnapshot(
      projectId,
      "baseline-fact",
      record,
      null,
      { action: "direct-update" },
      home,
    );
  }
  await writeJsonAtomic(join(dir, `${record.id}.json`), record);
  return record;
}

export async function searchBaseline(projectId, query, home, options = {}) {
  const dir = join(projectDir(projectId, home), "baseline");
  try {
    const records = await Promise.all((await readdir(dir)).filter((name) => name.endsWith(".json")).map((name) => readJson(join(dir, name))));
    return records.filter((item) => (options.includeInactive || ["active", "candidate", "needs-review"].includes(item.lifecycle))
      && matchesRecordQuery(item, query));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

export async function verifyBaselineFact(projectId, id, root, home) {
  const path = recordPath(projectId, id, home);
  const record = await readJson(path).catch((error) => {
    if (error.code === "ENOENT") throw new CompassError("record_not_found", "未找到基线事实。");
    throw error;
  });
  if (!(record.evidence || []).some((item) => item?.path)) return record;
  const before = semanticRecord(record);
  const previousLifecycle = record.lifecycle;
  const previousVerification = record.verification;
  const verification = await verifyEvidenceSnapshots(root, record.evidence, {
    observedRevision: record.revision ?? null,
  });
  if (verification.status === "stale" || verification.status === "unknown") {
    record.lifecycle = "needs-review";
    record.verification = verification;
  } else {
    record.evidence = await refreshEvidenceGitMetadata(root, record.evidence);
    if (previousLifecycle === "needs-review") {
      record.lifecycle = "needs-review";
      record.verification = {
        status: "stale",
        reason: "RequiresReconfirmation",
        message: "证据已恢复匹配，仍需人工重新确认。",
        observedRevision: verification.observedRevision,
        observedEvidenceFingerprint: verification.observedEvidenceFingerprint,
        requiresReconfirmation: true,
        verifiedAt: verification.verifiedAt,
        lastTransitionAt: previousVerification?.lastTransitionAt || verification.verifiedAt,
        issues: previousVerification?.issues?.length
          ? previousVerification.issues
          : [{ type: "requires-reconfirmation" }],
      };
    } else {
      record.verification = verification;
    }
  }
  if (
    previousVerification?.status !== record.verification.status
    || previousVerification?.reason !== record.verification.reason
  ) {
    record.verification.lastTransitionAt = verification.verifiedAt;
  }
  const next = semanticRecord(record);
  if (canonicalJson(before) === canonicalJson(next)) return record;
  record.updatedAt = new Date().toISOString();
  await writeJsonAtomic(path, record);
  return record;
}

function semanticRecord(record) {
  const value = structuredClone(record);
  delete value.updatedAt;
  if (value.verification) delete value.verification.verifiedAt;
  if (value.verification) delete value.verification.lastTransitionAt;
  if (value.verification) delete value.verification.message;
  return value;
}

export async function reviewBaselineFacts(projectId, root, home) {
  const records = await searchBaseline(projectId, "", home);
  const reviewed = [];
  for (const record of records) reviewed.push(await verifyBaselineFact(projectId, record.id, root, home));
  return reviewed;
}

export async function updateProfileCoverage(projectId, coverage, home) {
  const path = join(projectDir(projectId, home), "profile.json");
  const profile = await readJson(path);
  profile.coverage = coverage;
  profile.updatedAt = new Date().toISOString();
  await writeJsonAtomic(path, profile);
  return profile;
}
