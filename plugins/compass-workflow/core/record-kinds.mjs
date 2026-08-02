import { CompassError } from "./errors.mjs";

export const FORMAL_RECORD_KINDS = new Set(["baseline-fact", "relation", "scenario"]);
export const CURRENT_DIRECTORIES = Object.freeze({
  "baseline-fact": "baseline",
  relation: "relations",
  scenario: "scenarios",
});

export function assertFormalRecordKind(kind) {
  if (!FORMAL_RECORD_KINDS.has(kind)) {
    throw new CompassError("invalid_input", "正式记录类型无效。", { recordKind: kind });
  }
}

export function currentDirectoryFor(kind) {
  assertFormalRecordKind(kind);
  return CURRENT_DIRECTORIES[kind];
}
