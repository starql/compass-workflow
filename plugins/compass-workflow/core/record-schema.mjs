import {
  CANDIDATE_ACTIONS,
  CANDIDATE_EVENT_TYPES,
  CANDIDATE_SOURCE_TYPES,
  CANDIDATE_TARGET_KINDS,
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
  if (record.kind === "relation") {
    if (!RELATION_TYPES.has(record.relationType)) throw new CompassError("invalid_input", "关系类型无效。");
    validateEndpoint(record.from, "from");
    validateEndpoint(record.to, "to");
  } else if (record.relationType !== undefined || record.from !== undefined || record.to !== undefined) {
    throw new CompassError("invalid_input", "非关系记录不能包含关系字段。");
  }
  if (record.candidate !== undefined) validateCandidate(record);
  return record;
}
