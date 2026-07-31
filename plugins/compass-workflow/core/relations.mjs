import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import { SCHEMA_VERSION } from "./constants.mjs";
import { CompassError } from "./errors.mjs";
import {
  captureEvidenceSnapshots,
  refreshEvidenceGitMetadata,
  verifyEvidenceSnapshots,
} from "./evidence.mjs";
import { projectDir } from "./paths.mjs";
import { canonicalJson } from "./profile.mjs";
import { assertSafeContent } from "./privacy.mjs";
import { matchesRecordQuery } from "./query.mjs";
import { validateRecord } from "./record-schema.mjs";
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
      throw new CompassError("invalid_input", `关系记录的 ${field} 由 Core 管理。`);
    }
  }
}

function normalize(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function endpointKey(endpoint) {
  const slug = normalize(endpoint.key || endpoint.label)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug) return slug;
  return `node_${createHash("sha256").update(JSON.stringify(endpoint)).digest("hex").slice(0, 12)}`;
}

function normalizeEndpoint(endpoint, name) {
  if (!endpoint || typeof endpoint !== "object" || Array.isArray(endpoint) || !normalize(endpoint.label)) {
    throw new CompassError("invalid_input", `关系端点 ${name} 至少需要 label。`);
  }
  return {
    key: endpointKey(endpoint),
    label: normalize(endpoint.label),
    ...(endpoint.module ? { module: normalize(endpoint.module) } : {}),
    ...(endpoint.path ? { path: normalize(endpoint.path) } : {}),
  };
}

function relationPath(projectId, id, home) {
  return join(projectDir(projectId, home), "relations", `${id}.json`);
}

async function readExisting(projectId, id, home) {
  if (!id) return null;
  try {
    return await readJson(relationPath(projectId, id, home));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function assertId(id) {
  if (id && !/^[A-Za-z0-9_-]+$/.test(id)) throw new CompassError("invalid_input", "关系记录 ID 无效。");
}

function assertExpectedRevision(input, existing) {
  if (input.expectedRevision === undefined) return;
  if (input.expectedRevision !== existing?.revision) {
    throw new CompassError("revision_conflict", "关系记录 revision 已变化。", {
      targetRecordId: input.id,
      expectedRevision: input.expectedRevision,
      actualRevision: existing?.revision ?? null,
    });
  }
}

export async function upsertRelationRecord(projectId, input, root, home) {
  if (!input?.relationType || !input?.from || !input?.to) {
    throw new CompassError("invalid_input", "关系需要 relationType、from 和 to。");
  }
  assertSafeContent(input);
  assertNoManagedFields(input);
  assertId(input.id);
  const from = normalizeEndpoint(input.from, "from");
  const to = normalizeEndpoint(input.to, "to");
  const existing = input.id
    ? await readExisting(projectId, input.id, home)
    : (await searchRelationRecords(projectId, "", home)).find((item) => (
        item.relationType === input.relationType
        && item.from?.key === from.key
        && item.to?.key === to.key
      ));
  assertExpectedRevision(input, existing);
  const evidence = await captureEvidenceSnapshots(root, input.evidence ?? existing?.evidence ?? []);
  const authority = input.authority || existing?.authority || (evidence.length ? "evidence-supported" : "ai-inferred");
  const lifecycle = input.lifecycle || (authority === "ai-inferred" ? "candidate" : "active");
  if (lifecycle !== "candidate" && !input.candidate && !evidence.length) {
    throw new CompassError("invalid_input", "正式关系必须包含证据。");
  }
  const formal = !input.candidate && lifecycle !== "candidate";
  const existingFormal = existing && !existing.candidate && existing.lifecycle !== "candidate";
  if (existingFormal) await ensureBaseSnapshot(projectId, "relation", existing, home);
  const revision = existing
    ? formal
      ? (await allocateNextRevision(projectId, "relation", existing, home)).nextRevision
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
  const title = normalize(input.title) || `${from.label} ${input.relationType} ${to.label}`;
  const content = normalize(input.content) || `${from.label} 通过 ${input.relationType} 关联到 ${to.label}`;
  let record = validateRecord({
    schemaVersion: SCHEMA_VERSION,
    id: input.id || existing?.id || `rel_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
    projectId,
    kind: "relation",
    title,
    content,
    scope: input.scope || existing?.scope || {
      modules: [...new Set([from.module, to.module].filter(Boolean))],
      paths: [...new Set([from.path, to.path].filter(Boolean))],
    },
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
    relationType: input.relationType,
    from,
    to,
    ...(input.candidate ? { candidate: input.candidate } : {}),
  });
  const dir = join(projectDir(projectId, home), "relations");
  await mkdir(dir, { recursive: true });
  if (formal && !existing) {
    record = (await createInitialRevisionSnapshot(
      projectId,
      "relation",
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
      "relation",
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
      "relation",
      record,
      null,
      { action: "direct-update" },
      home,
    );
  }
  await writeJsonAtomic(join(dir, `${record.id}.json`), record);
  return record;
}

export async function searchRelationRecords(projectId, query = "", home, options = {}) {
  const dir = join(projectDir(projectId, home), "relations");
  let records;
  try {
    records = await Promise.all((await readdir(dir))
      .filter((name) => name.endsWith(".json"))
      .map((name) => readJson(join(dir, name))));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const moduleName = normalize(options.module).toLowerCase();
  return records.filter((item) => {
    if (!options.includeInactive && !["active", "candidate", "needs-review"].includes(item.lifecycle)) return false;
    if (moduleName && ![
      item.from?.module,
      item.to?.module,
      ...(item.scope?.modules || []),
    ].some((value) => normalize(value).toLowerCase() === moduleName)) return false;
    return matchesRecordQuery(item, query, [
      item.relationType,
      item.title,
      item.content,
      item.from?.key,
      item.from?.label,
      item.from?.module,
      item.from?.path,
      item.to?.key,
      item.to?.label,
      item.to?.module,
      item.to?.path,
    ]);
  });
}

export async function verifyRelationRecord(projectId, id, root, home) {
  const path = relationPath(projectId, id, home);
  const record = await readJson(path).catch((error) => {
    if (error.code === "ENOENT") throw new CompassError("record_not_found", "未找到关系记录。");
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
  if (canonicalJson(before) === canonicalJson(semanticRecord(record))) return record;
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

export async function reviewRelationRecords(projectId, root, home) {
  const records = await searchRelationRecords(projectId, "", home);
  const reviewed = [];
  for (const record of records) reviewed.push(await verifyRelationRecord(projectId, record.id, root, home));
  return reviewed;
}
