export const SCHEMA_VERSION = 1;
export const PRODUCT_VERSION = "1.1.0";
export const LOCK_TIMEOUT_MS = 1500;
export const RECALL_MAX_ITEMS = 12;
export const RECALL_MAX_CHARS = 2600;
export const CANDIDATE_TARGET_KINDS = new Set([
  "experience",
  "baseline-fact",
  "relation",
]);
export const CANDIDATE_EVENT_TYPES = new Set([
  "user-correction",
  "decision",
  "constraint",
  "root-cause",
  "rejected-approach",
  "verified-fact",
  "verified-relation",
]);
export const CANDIDATE_ACTIONS = new Set([
  "create-candidate",
  "merge-candidate",
  "mark-conflict",
  "noop",
]);
export const CANDIDATE_SOURCE_TYPES = new Set([
  "user-statement",
  "exploration",
  "code-change",
  "verification",
]);
export const ERROR_CODES = new Set([
  "invalid_input",
  "project_not_found",
  "project_identity_ambiguous",
  "record_not_found",
  "module_identity_conflict",
  "conflict_detected",
  "sensitive_content",
  "store_busy",
  "store_corrupt",
  "internal_error",
]);
