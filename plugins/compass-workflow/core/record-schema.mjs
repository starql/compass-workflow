import {
  CANDIDATE_ACTIONS,
  CANDIDATE_EVENT_TYPES,
  CANDIDATE_SOURCE_TYPES,
  CANDIDATE_TARGET_KINDS,
  VERIFICATION_REASONS,
  VERIFICATION_STATUSES,
} from "./constants.mjs";
import { CompassError } from "./errors.mjs";

const authorities = new Set(["ai-inferred", "evidence-supported", "user-confirmed"]);
const lifecycles = new Set(["candidate", "active", "needs-review", "superseded", "rejected"]);
const kinds = CANDIDATE_TARGET_KINDS;
export const RELATION_TYPES = new Set([
  "contains",
  "depends-on",
  "calls",
  "reads",
  "writes",
  "triggers",
  "transitions-to",
  "verifies",
  "explains",
]);
const fields = new Set([
  "schemaVersion",
  "id",
  "projectId",
  "kind",
  "title",
  "content",
  "scope",
  "authority",
  "lifecycle",
  "evidence",
  "provenance",
  "verification",
  "sensitivity",
  "revision",
  "supersedes",
  "createdAt",
  "updatedAt",
  "relationType",
  "from",
  "to",
  "candidate",
  "history",
  "participants",
  "steps",
]);

const candidateFields = new Set([
  "targetKind",
  "eventType",
  "proposedAction",
  "value",
  "source",
]);
const candidateValueFields = new Set([
  "futureUseful",
  "hardToRecompute",
  "specific",
  "scoped",
]);
const candidateSourceFields = new Set(["type", "reference"]);
const historyFields = new Set(["managed", "complete", "earliestAvailableRevision"]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertKnownFields(value, allowed, name) {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new CompassError("invalid_input", `${name}包含未知字段：${key}`);
  }
}

function validateCandidate(record) {
  const candidate = record.candidate;
  if (!isPlainObject(candidate)) {
    throw new CompassError("invalid_input", "候选元数据必须是对象。");
  }
  assertKnownFields(candidate, candidateFields, "候选元数据");
  if (!CANDIDATE_TARGET_KINDS.has(candidate.targetKind) || candidate.targetKind !== record.kind) {
    throw new CompassError("invalid_input", "候选目标类型与记录类型不一致。");
  }
  if (!CANDIDATE_EVENT_TYPES.has(candidate.eventType)) {
    throw new CompassError("invalid_input", "候选事件类型无效。");
  }
  if (!CANDIDATE_ACTIONS.has(candidate.proposedAction)) {
    throw new CompassError("invalid_input", "候选动作无效。");
  }
  if (candidate.proposedAction === "noop") {
    throw new CompassError("invalid_input", "noop 结果不能持久化为候选记录。");
  }
  if (record.authority !== "ai-inferred" || !["candidate", "needs-review"].includes(record.lifecycle)) {
    throw new CompassError("invalid_input", "候选元数据只能附加到 AI 候选或待复核记录。");
  }

  if (!isPlainObject(candidate.value)) {
    throw new CompassError("invalid_input", "候选价值门槛必须是对象。");
  }
  assertKnownFields(candidate.value, candidateValueFields, "候选价值门槛");
  for (const key of candidateValueFields) {
    if (candidate.value[key] !== true) {
      throw new CompassError("invalid_input", `候选价值门槛未满足：${key}`);
    }
  }

  if (!isPlainObject(candidate.source)) {
    throw new CompassError("invalid_input", "候选来源必须是对象。");
  }
  assertKnownFields(candidate.source, candidateSourceFields, "候选来源");
  if (!CANDIDATE_SOURCE_TYPES.has(candidate.source.type)) {
    throw new CompassError("invalid_input", "候选来源类型无效。");
  }
  if (typeof candidate.source.reference !== "string" || !candidate.source.reference.trim()) {
    throw new CompassError("invalid_input", "候选来源缺少 reference。");
  }
}

function validateEndpoint(endpoint, name) {
  if (!endpoint || typeof endpoint !== "object" || Array.isArray(endpoint)) {
    throw new CompassError("invalid_input", `关系端点 ${name} 必须是对象。`);
  }
  for (const key of ["key", "label"]) {
    if (typeof endpoint[key] !== "string" || !endpoint[key].trim()) {
      throw new CompassError("invalid_input", `关系端点 ${name} 缺少字段：${key}`);
    }
  }
  for (const key of ["module", "path"]) {
    if (endpoint[key] !== undefined && typeof endpoint[key] !== "string") {
      throw new CompassError("invalid_input", `关系端点 ${name} 的 ${key} 必须是字符串。`);
    }
  }
}

function validateHistory(history) {
  if (!isPlainObject(history)) throw new CompassError("invalid_input", "history 必须是对象。");
  assertKnownFields(history, historyFields, "history");
  if (history.managed !== true || typeof history.complete !== "boolean") {
    throw new CompassError("invalid_input", "history 标记无效。");
  }
  if (!Number.isInteger(history.earliestAvailableRevision) || history.earliestAvailableRevision < 1) {
    throw new CompassError("invalid_input", "history.earliestAvailableRevision 必须是正整数。");
  }
}

function validateScenario(record) {
  if (!Array.isArray(record.participants) || !record.participants.length || !Array.isArray(record.steps) || !record.steps.length) throw new CompassError("invalid_input", "场景必须包含非空 participants 和 steps。");
  const participants = new Set();
  const semanticParticipants = new Set();
  for (const item of record.participants) {
    if (!isPlainObject(item) || typeof item.participantId !== "string" || !item.participantId || !["actor", "module", "external"].includes(item.type) || typeof item.label !== "string" || !item.label.trim()) throw new CompassError("invalid_input", "场景参与者无效。");
    if (participants.has(item.participantId)) throw new CompassError("invalid_input", "场景 participantId 重复。");
    participants.add(item.participantId);
    if (item.type === "module" && (typeof item.moduleId !== "string" || !item.moduleId)) throw new CompassError("invalid_input", "模块参与者缺少 moduleId。");
    if (item.type !== "module" && item.moduleId !== undefined) throw new CompassError("invalid_input", "非模块参与者不能包含 moduleId。");
    const semantic = item.type === "module" ? `module:${String(item.moduleId).toLowerCase()}` : `${item.type}:${String(item.label).normalize("NFKC").trim().toLowerCase()}`;
    if (semanticParticipants.has(semantic)) throw new CompassError("invalid_input", "场景参与者语义身份重复。");
    semanticParticipants.add(semantic);
  }
  const steps = new Set();
  for (const item of record.steps) {
    if (!isPlainObject(item) || typeof item.stepId !== "string" || !item.stepId || !Number.isInteger(item.position) || item.position < 1 || !participants.has(item.fromParticipantId) || !participants.has(item.toParticipantId) || !["sync", "async", "response"].includes(item.messageType) || typeof item.label !== "string" || !item.label.trim() || !Array.isArray(item.evidence) || item.evidence.some((evidence) => !evidence || typeof evidence.path !== "string" || !evidence.path.trim()) || (!item.relationId && !item.evidence.length)) throw new CompassError("invalid_input", "场景步骤无效。");
    if (steps.has(item.stepId)) throw new CompassError("invalid_input", "场景 stepId 重复。");
    steps.add(item.stepId);
    if (item.relationId && (!Number.isInteger(item.relationRevision) || typeof item.relationFingerprint !== "string")) throw new CompassError("invalid_input", "关系步骤缺少 dependency snapshot。");
  }
}

function validateVerification(verification) {
  if (!isPlainObject(verification) || !VERIFICATION_STATUSES.has(verification.status)) {
    throw new CompassError("invalid_input", "verification.status 无效。");
  }
  if (verification.reason !== undefined && !VERIFICATION_REASONS.has(verification.reason)) {
    throw new CompassError("invalid_input", "verification.reason 无效。");
  }
  if (verification.observedRevision !== undefined
    && verification.observedRevision !== null
    && (!Number.isInteger(verification.observedRevision) || verification.observedRevision < 1)) {
    throw new CompassError("invalid_input", "verification.observedRevision 必须是正整数或 null。");
  }
  if (verification.requiresReconfirmation !== undefined
    && typeof verification.requiresReconfirmation !== "boolean") {
    throw new CompassError("invalid_input", "verification.requiresReconfirmation 必须是布尔值。");
  }
  if (verification.issues !== undefined && !Array.isArray(verification.issues)) {
    throw new CompassError("invalid_input", "verification.issues 必须是数组。");
  }
}

export function validateRecord(record) {
  for (const key of Object.keys(record)) if (!fields.has(key)) throw new CompassError("invalid_input", `记录包含未知字段：${key}`);
  for (const key of ["projectId", "title", "content", "authority", "lifecycle", "kind"]) {
    if (!record[key]) throw new CompassError("invalid_input", `记录缺少字段：${key}`);
  }
  if (!authorities.has(record.authority) || !lifecycles.has(record.lifecycle) || !kinds.has(record.kind)) {
    throw new CompassError("invalid_input", "记录枚举值无效。");
  }
  if (record.authority === "ai-inferred" && !["candidate", "needs-review", "rejected"].includes(record.lifecycle)) {
    throw new CompassError("invalid_input", "AI 推断记录必须保持候选、待复核或已拒绝状态。");
  }
  if (typeof record.id !== "string" || !/^[A-Za-z0-9_-]+$/.test(record.id)) {
    throw new CompassError("invalid_input", "记录 ID 无效。");
  }
  if (!Array.isArray(record.evidence) || !Array.isArray(record.provenance) || !Array.isArray(record.supersedes)) {
    throw new CompassError("invalid_input", "记录的 evidence、provenance 和 supersedes 必须是数组。");
  }
  validateVerification(record.verification);
  if (record.kind === "relation") {
    if (!RELATION_TYPES.has(record.relationType)) throw new CompassError("invalid_input", "关系类型无效。");
    validateEndpoint(record.from, "from");
    validateEndpoint(record.to, "to");
  } else if (record.kind === "scenario") {
    if (record.relationType !== undefined || record.from !== undefined || record.to !== undefined) throw new CompassError("invalid_input", "场景不能包含关系字段。");
    validateScenario(record);
  } else if (record.relationType !== undefined || record.from !== undefined || record.to !== undefined) {
    throw new CompassError("invalid_input", "非关系记录不能包含关系字段。");
  }
  if (record.candidate !== undefined) validateCandidate(record);
  if (record.history !== undefined) validateHistory(record.history);
  return record;
}
