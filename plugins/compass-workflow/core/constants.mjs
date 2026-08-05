export const SCHEMA_VERSION = 1;
export const PRODUCT_VERSION = "1.3.2";
export const LOCK_TIMEOUT_MS = 1500;
export const RECALL_MAX_ITEMS = 12;
export const RECALL_MAX_CHARS = 2600;
export const CANDIDATE_TARGET_KINDS = new Set([
  "experience",
  "baseline-fact",
  "relation",
  "scenario",
]);
export const CANDIDATE_EVENT_TYPES = new Set([
  "user-correction",
  "decision",
  "constraint",
  "root-cause",
  "rejected-approach",
  "verified-fact",
  "verified-relation",
  "verified-scenario",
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
export const VERIFICATION_STATUSES = new Set([
  "verified",
  "stale",
  "unknown",
  "unverified",
  "not-applicable",
]);
export const VERIFICATION_REASONS = new Set([
  "EvidenceMatches",
  "FileHashChanged",
  "FileMissing",
  "EvidenceUnreadable",
  "RequiresReconfirmation",
  "NoEvidence",
  "NotApplicable",
]);
export const ERROR_CODES = new Set([
  "invalid_input",
  "project_not_found",
  "project_identity_ambiguous",
  "record_not_found",
  "module_identity_conflict",
  "conflict_detected",
  "revision_conflict",
  "sensitive_content",
  "store_busy",
  "store_corrupt",
  "internal_error",
]);
