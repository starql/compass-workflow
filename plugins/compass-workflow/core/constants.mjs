export const SCHEMA_VERSION = 1;
export const PRODUCT_VERSION = "1.0.0";
export const LOCK_TIMEOUT_MS = 1500;
export const RECALL_MAX_ITEMS = 12;
export const RECALL_MAX_CHARS = 2600;
export const ERROR_CODES = new Set([
  "invalid_input",
  "project_not_found",
  "project_identity_ambiguous",
  "record_not_found",
  "conflict_detected",
  "sensitive_content",
  "store_busy",
  "store_corrupt",
  "internal_error",
]);
