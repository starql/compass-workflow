import { CompassError } from "./errors.mjs";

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

const validators = {
  updateCoverage: validateUpdateCoverage,
  upsertProjectModule: validateProjectModule,
  projectDocument: validateProjectDocument,
};

export function validateCompassAction(action, input) {
  object(input, "input");
  validators[action]?.(input);
  return input;
}
