import { CompassError } from "./errors.mjs";
import {
  MAINTENANCE_ACTIONS,
  MAINTENANCE_STATUSES,
} from "./maintenance-candidates.mjs";

export const MAINTENANCE_TARGET_KINDS = new Set(["baseline-fact", "relation", "scenario"]);

function object(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CompassError("invalid_input", `${name} 必须是对象。`);
  }
}

function string(value, name, options = {}) {
  if (typeof value !== "string" || (!options.allowEmpty && !value.trim())) {
    throw new CompassError("invalid_input", `${name} 必须是非空字符串。`);
  }
}

function optionalString(value, name) {
  if (value !== undefined) string(value, name);
}

function positiveInteger(value, name, options = {}) {
  if (value === undefined && options.optional) return;
  if (!Number.isInteger(value) || value < 1) {
    throw new CompassError("invalid_input", `${name} 必须是正整数。`);
  }
}

function pagination(input) {
  positiveInteger(input.limit, "limit", { optional: true });
  if (input.limit !== undefined && input.limit > 50) {
    throw new CompassError("invalid_input", "limit 必须是 1 到 50 的整数。");
  }
  optionalString(input.cursor, "cursor");
}

function validateExpectedRevision(input) {
  positiveInteger(input.expectedRevision, "expectedRevision", { optional: true });
}

function stringArray(value, name) {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    throw new CompassError("invalid_input", `${name} 必须是非空字符串数组。`);
  }
}

function validateUpdateCoverage(input) {
  string(input.cwd, "cwd");
  stringArray(input.observedPaths, "observedPaths");
  stringArray(input.resolvedUnknownIds, "resolvedUnknownIds");
  if (input.unknowns !== undefined) {
    if (!Array.isArray(input.unknowns)) throw new CompassError("invalid_input", "unknowns 必须是数组。");
    for (const [index, unknown] of input.unknowns.entries()) {
      object(unknown, `unknowns[${index}]`);
      string(unknown.content, `unknowns[${index}].content`);
      stringArray(unknown.modules, `unknowns[${index}].modules`);
      stringArray(unknown.paths, `unknowns[${index}].paths`);
    }
  }
}

function validateProjectModule(input) {
  string(input.cwd, "cwd");
  string(input.key, "key");
  optionalString(input.label, "label");
  stringArray(input.aliases, "aliases");
  if (input.moduleId !== undefined) {
    string(input.moduleId, "moduleId");
    if (!/^mod_[a-f0-9]{16}$/.test(input.moduleId)) {
      throw new CompassError("invalid_input", "moduleId 格式无效。");
    }
  }
}

function validateProjectDocument(input) {
  string(input.cwd, "cwd");
  optionalString(input.module, "module");
}

function validateReviewQueue(input) {
  string(input.cwd, "cwd");
  optionalString(input.query, "query");
  optionalString(input.module, "module");
  pagination(input);
}

function validateMaintenanceProposal(input) {
  string(input.cwd, "cwd");
  if (!MAINTENANCE_TARGET_KINDS.has(input.targetKind)) {
    throw new CompassError("invalid_input", "targetKind 无效。");
  }
  string(input.targetRecordId, "targetRecordId");
  if (!MAINTENANCE_ACTIONS.has(input.action)) {
    throw new CompassError("invalid_input", "维护动作无效。");
  }
  positiveInteger(input.baseRevision, "baseRevision");
  string(input.baseFingerprint, "baseFingerprint");
  object(input.proposal, "proposal");
  string(input.reasoning, "reasoning");
  object(input.source, "source");
}

function validateMaintenanceCandidates(input) {
  string(input.cwd, "cwd");
  optionalString(input.id, "id");
  optionalString(input.targetRecordId, "targetRecordId");
  if (input.status !== undefined && !MAINTENANCE_STATUSES.has(input.status)) {
    throw new CompassError("invalid_input", "维护候选状态无效。");
  }
  pagination(input);
}

function validateMaintenanceCandidateMutation(input) {
  string(input.cwd, "cwd");
  string(input.id, "id");
}

function validateRecordHistory(input) {
  string(input.cwd, "cwd");
  if (!MAINTENANCE_TARGET_KINDS.has(input.targetKind)) {
    throw new CompassError("invalid_input", "targetKind 无效。");
  }
  string(input.recordId, "recordId");
  pagination(input);
}

function validateConfigureAutoLearning(input) {
  string(input.cwd, "cwd");
  if (input.workspaceCwd !== undefined) string(input.workspaceCwd, "workspaceCwd");
  if (input.enabled !== undefined && typeof input.enabled !== "boolean") {
    throw new CompassError("invalid_input", "enabled 必须是布尔值。");
  }
  if (input.mode !== undefined && input.mode !== "trusted") {
    throw new CompassError("invalid_input", "mode 当前只支持 trusted。");
  }
}

function validateCompleteAutoLearning(input) {
  string(input.cwd, "cwd");
}

const validators = {
  updateCoverage: validateUpdateCoverage,
  upsertProjectModule: validateProjectModule,
  projectDocument: validateProjectDocument,
  upsertBaseline: validateExpectedRevision,
  upsertRelation: validateExpectedRevision,
  getReviewQueue: validateReviewQueue,
  proposeRecordMaintenance: validateMaintenanceProposal,
  listRecordMaintenanceCandidates: validateMaintenanceCandidates,
  confirmRecordMaintenance: validateMaintenanceCandidateMutation,
  rejectRecordMaintenance: validateMaintenanceCandidateMutation,
  recordHistory: validateRecordHistory,
  configureAutoLearning: validateConfigureAutoLearning,
  completeAutoLearningCycle: validateCompleteAutoLearning,
};

export function validateCompassAction(action, input) {
  object(input, "input");
  validators[action]?.(input);
  return input;
}
