import { CompassError } from "./errors.mjs";

const authorities = new Set(["ai-inferred", "evidence-supported", "user-confirmed"]);
const lifecycles = new Set(["candidate", "active", "needs-review", "superseded", "rejected"]);
const kinds = new Set(["baseline-fact", "experience", "relation"]);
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
]);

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
  if (record.authority === "ai-inferred" && record.lifecycle !== "candidate" && record.lifecycle !== "needs-review") {
    throw new CompassError("invalid_input", "AI 推断记录必须从候选状态开始。");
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
  return record;
}
