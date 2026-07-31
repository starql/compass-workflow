import { createHash, randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  CANDIDATE_SOURCE_TYPES,
  SCHEMA_VERSION,
} from "./constants.mjs";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import { captureEvidenceSnapshots } from "./evidence.mjs";
import { CompassError } from "./errors.mjs";
import { assertSafeContent } from "./privacy.mjs";
import { canonicalJson, ensureProjectSubdirectory } from "./profile.mjs";
import { RELATION_TYPES } from "./record-schema.mjs";

export const MAINTENANCE_ACTIONS = new Set([
  "refresh-evidence",
  "revise-record",
  "retire-record",
]);

export const MAINTENANCE_STATUSES = new Set([
  "candidate",
  "confirmed",
  "rejected",
]);

const TARGET_KINDS = new Set(["baseline-fact", "relation"]);
const TOP_LEVEL_FIELDS = new Set([
  "targetKind",
  "targetRecordId",
  "action",
  "baseRevision",
  "baseFingerprint",
  "proposal",
  "reasoning",
  "source",
]);
const SOURCE_FIELDS = new Set(["type", "reference"]);
const SCOPE_FIELDS = new Set(["modules", "paths"]);
const EVIDENCE_FIELDS = new Set(["path", "line", "note"]);
const FACT_REVISION_FIELDS = new Set(["title", "content", "scope", "evidence", "authority"]);
const RELATION_REVISION_FIELDS = new Set([
  ...FACT_REVISION_FIELDS,
  "relationType",
  "from",
  "to",
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertKnownFields(value, allowed, name) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new CompassError("invalid_input", `${name}包含未知字段：${key}`);
  }
}

function normalize(value) {
  return String(value || "").normalize("NFKC").trim().replace(/\s+/g, " ");
}

function normalizeStringArray(value, name) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    throw new CompassError("invalid_input", `${name} 必须是非空字符串数组。`);
  }
  return [...new Set(value.map(normalize).filter(Boolean))].sort();
}

function normalizeScope(value) {
  if (!isPlainObject(value)) throw new CompassError("invalid_input", "proposal.scope 必须是对象。");
  assertKnownFields(value, SCOPE_FIELDS, "proposal.scope ");
  return {
    modules: normalizeStringArray(value.modules || [], "proposal.scope.modules"),
    paths: normalizeStringArray(value.paths || [], "proposal.scope.paths"),
  };
}

function normalizeSource(value) {
  if (!isPlainObject(value)) throw new CompassError("invalid_input", "source 必须是对象。");
  assertKnownFields(value, SOURCE_FIELDS, "source ");
  if (!CANDIDATE_SOURCE_TYPES.has(value.type)) {
    throw new CompassError("invalid_input", "维护候选来源类型无效。");
  }
  const reference = normalize(value.reference);
  if (!reference) throw new CompassError("invalid_input", "维护候选来源缺少 reference。");
  return { type: value.type, reference };
}

function normalizeEvidenceInput(value) {
  if (!Array.isArray(value)) throw new CompassError("invalid_input", "proposal.evidence 必须是数组。");
  return value.map((item, index) => {
    if (!isPlainObject(item)) throw new CompassError("invalid_input", `proposal.evidence[${index}] 必须是对象。`);
    assertKnownFields(item, EVIDENCE_FIELDS, `proposal.evidence[${index}] `);
    if (typeof item.path !== "string" || !item.path.trim()) {
      throw new CompassError("invalid_input", `proposal.evidence[${index}] 缺少 path。`);
    }
    if (item.line !== undefined && (!Number.isInteger(item.line) || item.line < 1)) {
      throw new CompassError("invalid_input", `proposal.evidence[${index}].line 必须是正整数。`);
    }
    if (item.note !== undefined && typeof item.note !== "string") {
      throw new CompassError("invalid_input", `proposal.evidence[${index}].note 必须是字符串。`);
    }
    return {
      path: item.path.trim(),
      ...(item.line === undefined ? {} : { line: item.line }),
      ...(item.note === undefined ? {} : { note: normalize(item.note) }),
    };
  });
}

function normalizeEndpoint(value, name) {
  if (!isPlainObject(value)) throw new CompassError("invalid_input", `proposal.${name} 必须是对象。`);
  const allowed = new Set(["key", "label", "module", "path"]);
  assertKnownFields(value, allowed, `proposal.${name} `);
  const label = normalize(value.label);
  const key = normalize(value.key || value.label).toLowerCase();
  if (!label || !key) throw new CompassError("invalid_input", `proposal.${name} 缺少 key 或 label。`);
  return {
    key,
    label,
    ...(value.module ? { module: normalize(value.module) } : {}),
    ...(value.path ? { path: normalize(value.path) } : {}),
  };
}

function appendProvenance(target, source) {
  const current = Array.isArray(target.provenance) ? target.provenance.map((item) => structuredClone(item)) : [];
  const key = `${source.type}:${source.reference}`;
  if (!current.some((item) => `${item?.type}:${item?.reference}` === key)) current.push({ ...source });
  return current;
}

function baseProposedState(target, source) {
  const proposed = {
    id: target.id,
    projectId: target.projectId,
    kind: target.kind,
    title: target.title,
    content: target.content,
    scope: structuredClone(target.scope || { modules: [], paths: [] }),
    authority: target.authority,
    lifecycle: target.lifecycle,
    evidence: structuredClone(target.evidence || []),
    provenance: appendProvenance(target, source),
    sensitivity: target.sensitivity || "normal",
    supersedes: structuredClone(target.supersedes || []),
    createdAt: target.createdAt,
  };
  if (target.kind === "relation") {
    proposed.relationType = target.relationType;
    proposed.from = structuredClone(target.from);
    proposed.to = structuredClone(target.to);
  }
  return proposed;
}

async function normalizeProposedState(root, input, target, source) {
  const proposal = input.proposal;
  if (!isPlainObject(proposal)) throw new CompassError("invalid_input", "proposal 必须是对象。");
  const proposed = baseProposedState(target, source);
  if (input.action === "refresh-evidence") {
    if (target.lifecycle !== "needs-review") {
      throw new CompassError("invalid_input", "refresh-evidence 只能用于 needs-review 正式记录。");
    }
    assertKnownFields(proposal, new Set(["evidence"]), "refresh proposal ");
    const evidence = normalizeEvidenceInput(proposal.evidence);
    if (!evidence.length) throw new CompassError("invalid_input", "refresh-evidence 至少需要一项证据。");
    proposed.evidence = await captureEvidenceSnapshots(root, evidence);
    proposed.lifecycle = "active";
    proposed.authority = "evidence-supported";
    return proposed;
  }
  if (input.action === "retire-record") {
    assertKnownFields(proposal, new Set(["evidence"]), "retire proposal ");
    proposed.lifecycle = "superseded";
    return proposed;
  }

  const allowed = target.kind === "relation" ? RELATION_REVISION_FIELDS : FACT_REVISION_FIELDS;
  assertKnownFields(proposal, allowed, "revise proposal ");
  for (const field of ["title", "content", "scope", "evidence"]) {
    if (proposal[field] === undefined) throw new CompassError("invalid_input", `revise proposal 缺少字段：${field}`);
  }
  proposed.title = normalize(proposal.title);
  proposed.content = normalize(proposal.content);
  if (!proposed.title || !proposed.content) throw new CompassError("invalid_input", "revise proposal 的 title 和 content 不能为空。");
  proposed.scope = normalizeScope(proposal.scope);
  const evidence = normalizeEvidenceInput(proposal.evidence);
  if (!evidence.length) throw new CompassError("invalid_input", "revise-record 至少需要一项证据。");
  proposed.evidence = await captureEvidenceSnapshots(root, evidence);
  if (proposal.authority !== undefined && proposal.authority !== "evidence-supported") {
    throw new CompassError("invalid_input", "revise-record 的 authority 必须为 evidence-supported。");
  }
  proposed.authority = "evidence-supported";
  proposed.lifecycle = "active";
  if (target.kind === "relation") {
    for (const field of ["relationType", "from", "to"]) {
      if (proposal[field] === undefined) throw new CompassError("invalid_input", `关系 revise proposal 缺少字段：${field}`);
    }
    if (!RELATION_TYPES.has(proposal.relationType)) {
      throw new CompassError("invalid_input", "关系 revise proposal 的 relationType 无效。");
    }
    proposed.relationType = proposal.relationType;
    proposed.from = normalizeEndpoint(proposal.from, "from");
    proposed.to = normalizeEndpoint(proposal.to, "to");
  }
  return proposed;
}

function fingerprint(value) {
  return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`;
}

function assertCandidateInput(projectId, input, target, currentFingerprint) {
  if (!isPlainObject(input)) throw new CompassError("invalid_input", "维护候选输入必须是对象。");
  assertSafeContent(input);
  assertKnownFields(input, TOP_LEVEL_FIELDS, "维护候选输入");
  if (!TARGET_KINDS.has(input.targetKind) || input.targetKind !== target?.kind) {
    throw new CompassError("invalid_input", "维护目标类型不匹配。");
  }
  if (!MAINTENANCE_ACTIONS.has(input.action)) throw new CompassError("invalid_input", "维护动作无效。");
  if (typeof input.targetRecordId !== "string" || !/^[A-Za-z0-9_-]+$/.test(input.targetRecordId)
    || input.targetRecordId !== target?.id) {
    throw new CompassError("invalid_input", "维护目标记录 ID 无效。");
  }
  if (target.projectId !== projectId || target.candidate || ["candidate", "rejected", "superseded"].includes(target.lifecycle)) {
    throw new CompassError("invalid_input", "目标不是可维护的正式 current record。");
  }
  if (!Number.isInteger(input.baseRevision) || input.baseRevision < 1 || typeof input.baseFingerprint !== "string") {
    throw new CompassError("invalid_input", "维护候选缺少有效基础版本。");
  }
  if (input.baseRevision !== target.revision || input.baseFingerprint !== currentFingerprint) {
    throw new CompassError("revision_conflict", "维护候选的基础版本已变化。", {
      targetRecordId: target.id,
      expectedRevision: input.baseRevision,
      actualRevision: target.revision,
    });
  }
  if (typeof input.reasoning !== "string" || !input.reasoning.trim()) {
    throw new CompassError("invalid_input", "维护候选需要 reasoning。");
  }
}

async function candidatesDirectory(projectId, home) {
  return ensureProjectSubdirectory(projectId, home, "maintenance-candidates");
}

function candidatePath(dir, id) {
  if (typeof id !== "string" || !/^maint_[a-f0-9]{20}$/.test(id)) {
    throw new CompassError("invalid_input", "维护候选 ID 无效。");
  }
  return join(dir, `${id}.json`);
}

async function readAll(projectId, home) {
  const dir = await candidatesDirectory(projectId, home);
  const names = await readdir(dir);
  return Promise.all(names
    .filter((name) => /^maint_[a-f0-9]{20}\.json$/.test(name))
    .map((name) => readJson(join(dir, name))));
}

export async function proposeMaintenanceCandidate(
  projectId,
  root,
  input,
  target,
  home,
  currentFingerprint,
  options = {},
) {
  assertCandidateInput(projectId, input, target, currentFingerprint);
  const source = normalizeSource(input.source);
  const proposedState = await normalizeProposedState(root, input, target, source);
  assertSafeContent(proposedState);
  await options.preflight?.(proposedState);
  const proposedFingerprint = fingerprint(proposedState);
  const existing = (await readAll(projectId, home)).find((item) => (
    item.status === "candidate"
    && item.targetRecordId === target.id
    && item.baseRevision === input.baseRevision
    && item.baseFingerprint === input.baseFingerprint
    && item.action === input.action
    && item.proposedFingerprint === proposedFingerprint
  ));
  if (existing) return { action: "noop", candidate: existing };
  const now = new Date().toISOString();
  const candidate = {
    schemaVersion: SCHEMA_VERSION,
    id: `maint_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
    projectId,
    status: "candidate",
    targetKind: input.targetKind,
    targetRecordId: target.id,
    action: input.action,
    baseRevision: input.baseRevision,
    baseFingerprint: input.baseFingerprint,
    proposedFingerprint,
    proposedState,
    reasoning: normalize(input.reasoning),
    source,
    result: null,
    createdAt: now,
    updatedAt: now,
  };
  const dir = await candidatesDirectory(projectId, home);
  await writeJsonAtomic(candidatePath(dir, candidate.id), candidate);
  return { action: "created", candidate };
}

export async function getMaintenanceCandidate(projectId, id, home) {
  const dir = await candidatesDirectory(projectId, home);
  return readJson(candidatePath(dir, id)).catch((error) => {
    if (error.code === "ENOENT") throw new CompassError("record_not_found", "未找到维护候选。", { id });
    throw error;
  });
}

function filterFingerprint(input) {
  return fingerprint({
    id: input.id || null,
    targetRecordId: input.targetRecordId || null,
    status: input.status || null,
  });
}

function encodeCursor(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function decodeCursor(value) {
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new CompassError("invalid_input", "维护候选 cursor 无效。");
  }
}

export async function listMaintenanceCandidates(projectId, input = {}, home) {
  if (!isPlainObject(input)) throw new CompassError("invalid_input", "维护候选查询必须是对象。");
  if (input.id !== undefined && !/^maint_[a-f0-9]{20}$/.test(input.id)) {
    throw new CompassError("invalid_input", "维护候选查询 ID 无效。");
  }
  if (input.targetRecordId !== undefined
    && (typeof input.targetRecordId !== "string" || !/^[A-Za-z0-9_-]+$/.test(input.targetRecordId))) {
    throw new CompassError("invalid_input", "维护候选目标 ID 无效。");
  }
  if (input.status !== undefined && !MAINTENANCE_STATUSES.has(input.status)) {
    throw new CompassError("invalid_input", "维护候选状态无效。");
  }
  const limit = input.limit === undefined ? 20 : input.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new CompassError("invalid_input", "limit 必须是 1 到 50 的整数。");
  }
  const filter = filterFingerprint(input);
  const cursor = input.cursor ? decodeCursor(input.cursor) : null;
  if (cursor && (cursor.filter !== filter || typeof cursor.lastId !== "string")) {
    throw new CompassError("invalid_input", "维护候选 cursor 与查询条件不匹配。");
  }
  const records = (await readAll(projectId, home))
    .filter((item) => (!input.id || item.id === input.id)
      && (!input.targetRecordId || item.targetRecordId === input.targetRecordId)
      && (!input.status || item.status === input.status))
    .sort((left, right) => (
      String(right.updatedAt).localeCompare(String(left.updatedAt))
      || String(left.id).localeCompare(String(right.id))
    ));
  const cursorIndex = cursor ? records.findIndex((item) => item.id === cursor.lastId) : -1;
  if (cursor && cursorIndex < 0) {
    throw new CompassError("invalid_input", "维护候选 cursor 对应的记录已变化，请重新查询。");
  }
  const start = cursor ? cursorIndex + 1 : 0;
  const items = records.slice(start, start + limit);
  const truncated = start + items.length < records.length;
  return {
    items,
    matched: records.length,
    truncated,
    nextCursor: truncated ? encodeCursor({ filter, lastId: items.at(-1).id }) : null,
  };
}

export async function rejectMaintenanceCandidate(projectId, id, home) {
  const candidate = await getMaintenanceCandidate(projectId, id, home);
  if (candidate.status === "rejected") return candidate;
  if (candidate.status === "confirmed") {
    throw new CompassError("invalid_input", "已确认的维护候选不能拒绝。", { id });
  }
  const next = {
    ...candidate,
    status: "rejected",
    updatedAt: new Date().toISOString(),
  };
  const dir = await candidatesDirectory(projectId, home);
  await writeJsonAtomic(candidatePath(dir, id), next);
  return next;
}

export async function settleMaintenanceCandidate(projectId, id, result, home) {
  const candidate = await getMaintenanceCandidate(projectId, id, home);
  if (candidate.status === "confirmed") return candidate;
  if (candidate.status === "rejected") {
    throw new CompassError("invalid_input", "已拒绝的维护候选不能确认。", { id });
  }
  const next = {
    ...candidate,
    status: "confirmed",
    result: structuredClone(result),
    updatedAt: result.confirmedAt || new Date().toISOString(),
  };
  const dir = await candidatesDirectory(projectId, home);
  await writeJsonAtomic(candidatePath(dir, id), next);
  return next;
}
