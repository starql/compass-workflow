import { createHash } from "node:crypto";

function codePointCompare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function normalizedText(value) {
  return typeof value === "string" ? value.normalize("NFKC").trim() : "";
}

export function normalizeModuleKey(value) {
  return normalizedText(value).toLowerCase();
}

function normalizedStrings(values) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map((value) => normalizedText(value))
    .filter(Boolean))].sort(codePointCompare);
}

/** 只接受 JSON 值，并以 Unicode code point 顺序序列化对象 key。 */
export function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null";
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined && typeof value[key] !== "function")
      .sort(codePointCompare)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(",")}}`;
  }
  return "null";
}

function legacyModuleId(key) {
  return `mod_${createHash("sha256").update(canonicalJson(["legacy-module", key])).digest("hex").slice(0, 16)}`;
}

function cloneStable(value) {
  return JSON.parse(canonicalJson(value));
}

function sortById(values) {
  return [...values].sort((left, right) => codePointCompare(String(left.id || ""), String(right.id || "")));
}

function currentLifecycle(record) {
  return ["active", "candidate", "needs-review"].includes(record?.lifecycle);
}

function currentUnknown(unknown) {
  return !(unknown && typeof unknown === "object" && ["resolved", "rejected"].includes(unknown.status));
}

/**
 * 兼容 profile.modules 的旧 string[] 格式。此函数纯计算，不会回写 profile，
 * 因而 legacy 模块的时间始终取 profile 已有字段或 null。
 */
export function normalizeModuleRegistry(profile = {}) {
  const items = Array.isArray(profile.modules) ? profile.modules : [];
  const byId = new Map();
  for (const item of items) {
    const rawKey = typeof item === "string" ? item : item?.key;
    const key = normalizeModuleKey(rawKey);
    if (!key) continue;
    const object = item && typeof item === "object" && !Array.isArray(item) ? item : {};
    const id = normalizedText(object.id) || legacyModuleId(key);
    const aliases = [...new Set((Array.isArray(object.aliases) ? object.aliases : [])
      .map(normalizeModuleKey)
      .filter((alias) => alias && alias !== key))].sort(codePointCompare);
    const candidate = {
      id,
      key,
      label: normalizedText(object.label) || normalizedText(rawKey) || key,
      aliases,
      createdAt: object.createdAt ?? profile.createdAt ?? null,
      updatedAt: object.updatedAt ?? profile.updatedAt ?? null,
    };
    const existing = byId.get(id);
    if (!existing || canonicalJson(candidate) < canonicalJson(existing)) byId.set(id, candidate);
  }
  return [...byId.values()].sort((left, right) => codePointCompare(left.id, right.id));
}

function createModuleResolver(profile) {
  const modules = normalizeModuleRegistry(profile);
  const byId = new Map(modules.map((module) => [module.id, module]));
  const byKey = new Map();
  for (const module of modules) {
    for (const key of [module.key, ...module.aliases]) {
      const existing = byKey.get(key);
      if (!existing || codePointCompare(module.id, existing.id) < 0) byKey.set(key, module);
    }
  }

  function resolve(value) {
    const text = normalizedText(value);
    if (!text) return null;
    const direct = byId.get(text);
    if (direct) return direct;
    const key = normalizeModuleKey(text);
    const existing = byKey.get(key);
    if (existing) return existing;
    const transient = {
      id: legacyModuleId(key),
      key,
      label: text,
      aliases: [],
      createdAt: null,
      updatedAt: null,
    };
    byId.set(transient.id, transient);
    byKey.set(key, transient);
    modules.push(transient);
    return transient;
  }

  return {
    profile,
    modules,
    resolve,
    list: () => [...modules].sort((left, right) => codePointCompare(left.moduleId || left.id, right.moduleId || right.id)),
  };
}

function resolveModules(values, resolve) {
  return [...new Map((Array.isArray(values) ? values : [])
    .map(resolve)
    .filter(Boolean)
    .map((module) => [module.id, module])).values()].sort((left, right) => codePointCompare(left.id, right.id));
}

function recordModules(record, resolve) {
  const values = [...(record?.scope?.modules || [])];
  if (record?.kind === "relation" || record?.relationType) {
    values.push(record.from?.module, record.to?.module);
  }
  return resolveModules(values, resolve);
}

function relationModules(relation, resolve) {
  return resolveModules([
    ...(relation?.scope?.modules || []),
    relation?.from?.module,
    relation?.to?.module,
  ], resolve);
}

/** 返回关系受影响的模块身份：scope.modules ∪ from.module ∪ to.module。 */
export function getAffectedModuleIds(relation, profile = {}) {
  const resolver = createModuleResolver(profile);
  return relationModules(relation, resolver.resolve).map((module) => module.id);
}

/** 只有两个显式 endpoint module 都存在且归一化身份不同，才是跨模块关系。 */
export function isCrossModuleRelation(relation, profile = {}) {
  const resolver = createModuleResolver(profile);
  const from = resolver.resolve(relation?.from?.module);
  const to = resolver.resolve(relation?.to?.module);
  return Boolean(from && to && from.id !== to.id);
}

/** open conflict 且至少两个关联记录仍处于当前生命周期时才进入当前视图。 */
export function isEffectiveOpenConflict(conflict, records) {
  if (conflict?.status !== "open" || !Array.isArray(conflict.recordIds)) return false;
  const recordById = records instanceof Map
    ? records
    : new Map((Array.isArray(records) ? records : []).map((record) => [record.id, record]));
  const currentIds = new Set(conflict.recordIds.filter((id) => currentLifecycle(recordById.get(id))));
  return currentIds.size >= 2;
}

function sortedRecordCollection(values) {
  const byId = new Map();
  for (const value of Array.isArray(values) ? values : []) {
    if (!value?.id) continue;
    const stable = cloneStable(value);
    if (stable.scope && typeof stable.scope === "object") {
      stable.scope.modules = normalizedStrings(stable.scope.modules);
      stable.scope.paths = normalizedStrings(stable.scope.paths);
    }
    if (Array.isArray(stable.evidence)) stable.evidence.sort((left, right) => codePointCompare(canonicalJson(left), canonicalJson(right)));
    if (Array.isArray(stable.provenance)) stable.provenance.sort((left, right) => codePointCompare(canonicalJson(left), canonicalJson(right)));
    if (Array.isArray(stable.supersedes)) stable.supersedes.sort(codePointCompare);
    if (Array.isArray(stable.recordIds)) stable.recordIds.sort(codePointCompare);
    const existing = byId.get(stable.id);
    if (!existing || canonicalJson(stable) < canonicalJson(existing)) byId.set(stable.id, stable);
  }
  return sortById([...byId.values()]);
}

function collectEvidencePaths(records) {
  return normalizedStrings(records.flatMap((record) => (record.evidence || []).map((evidence) => evidence?.path)));
}

function stateCounts(records, relations, conflicts, unknowns) {
  const states = { active: 0, candidate: 0, needsReview: 0, conflicts: conflicts.length, unknowns: unknowns.length };
  for (const item of [...records, ...relations]) {
    if (item.lifecycle === "active") states.active += 1;
    if (item.lifecycle === "candidate") states.candidate += 1;
    if (item.lifecycle === "needs-review") states.needsReview += 1;
  }
  return states;
}

function normalizeUnknowns(profile) {
  const unknowns = Array.isArray(profile?.coverage?.unknowns) ? profile.coverage.unknowns : [];
  const values = unknowns.filter(currentUnknown).map((unknown, index) => {
    if (typeof unknown === "string") {
      return { id: `unknown_legacy_${index}`, content: unknown, modules: [], paths: [] };
    }
    const stable = cloneStable(unknown);
    stable.modules = normalizedStrings(stable.modules);
    stable.paths = normalizedStrings(stable.paths);
    return stable;
  });
  return values.sort((left, right) => codePointCompare(String(left.id || left.content || ""), String(right.id || right.content || "")));
}

/**
 * 从权威快照生成纯派生认知模型。它不读取文件、不会写入 profile，也不会猜测模块。
 */
export function buildCognitiveModel({ project = {}, profile = {}, baseline = [], relations = [], scenarios = [], memories = [], conflicts = [] } = {}) {
  const resolver = createModuleResolver(profile);
  const allRecords = sortedRecordCollection([...baseline, ...memories, ...relations, ...scenarios]);
  const visible = allRecords.filter(currentLifecycle);
  const visibleById = new Map(visible.map((record) => [record.id, record]));
  const currentRelations = visible.filter((record) => record.kind === "relation" || record.relationType);
  const currentRecords = visible.filter((record) => !(record.kind === "relation" || record.relationType || record.kind === "scenario"));
  const currentScenarios = visible.filter((record) => record.kind === "scenario");
  const currentUnknowns = normalizeUnknowns(profile);
  const currentConflicts = sortedRecordCollection(conflicts).filter((conflict) => isEffectiveOpenConflict(conflict, visibleById));

  const modules = new Map();
  const endpointLabels = new Map();
  const labelWeight = (lifecycle) => lifecycle === "active" ? 3 : lifecycle === "needs-review" ? 2 : 1;
  const offerEndpointLabel = (identity, label, relation) => {
    const value = normalizedText(label);
    if (!identity || !value || normalizeModuleKey(value) === identity.key) return;
    const candidate = { label: value, weight: labelWeight(relation.lifecycle), recordId: relation.id };
    const current = endpointLabels.get(identity.id);
    if (!current || candidate.weight > current.weight
      || (candidate.weight === current.weight && codePointCompare(candidate.recordId, current.recordId) < 0)) {
      endpointLabels.set(identity.id, candidate);
    }
  };
  const ensureModule = (identity) => {
    if (!identity) return null;
    if (!modules.has(identity.id)) {
      modules.set(identity.id, {
        moduleId: identity.id,
        moduleKey: identity.key,
        label: identity.label,
        aliases: identity.aliases || [],
        states: null,
        candidateOnly: false,
        unknownOnly: false,
        records: [],
        relations: [],
        conflicts: [],
        unknowns: [],
        evidencePaths: [],
        scenarios: [],
        scenarioIds: [],
      });
    }
    return modules.get(identity.id);
  };

  // 已登记模块即使暂时没有记录也属于项目骨架；文件夹或路径不会单独创建模块。
  for (const identity of resolver.modules) ensureModule(identity);

  const moduleIdsByRecord = new Map();
  for (const record of currentRecords) {
    const identities = recordModules(record, resolver.resolve);
    moduleIdsByRecord.set(record.id, identities.map((item) => item.id));
    for (const identity of identities) ensureModule(identity).records.push(record);
  }
  for (const relation of currentRelations) {
    const identities = relationModules(relation, resolver.resolve);
    moduleIdsByRecord.set(relation.id, identities.map((item) => item.id));
    for (const identity of identities) ensureModule(identity).relations.push(relation);
    offerEndpointLabel(resolver.resolve(relation.from?.module), relation.from?.label, relation);
    offerEndpointLabel(resolver.resolve(relation.to?.module), relation.to?.label, relation);
  }
  for (const scenario of currentScenarios) {
    const identities = resolveModules([...(scenario.scope?.modules || []), ...(scenario.participants || []).filter((item) => item.type === "module").map((item) => item.moduleId)], resolver.resolve);
    moduleIdsByRecord.set(scenario.id, identities.map((item) => item.id));
    for (const identity of identities) ensureModule(identity).scenarios.push(scenario);
  }
  for (const unknown of currentUnknowns) {
    const identities = resolveModules(unknown.modules, resolver.resolve);
    for (const identity of identities) ensureModule(identity).unknowns.push(unknown);
  }
  for (const conflict of currentConflicts) {
    const affected = new Set(conflict.recordIds.flatMap((id) => moduleIdsByRecord.get(id) || []));
    for (const moduleId of [...affected].sort(codePointCompare)) modules.get(moduleId)?.conflicts.push(conflict);
  }

  const outputModules = [...modules.values()].map((module) => {
    const identity = resolver.resolve(module.moduleId);
    const automaticLabel = endpointLabels.get(module.moduleId)?.label;
    if (identity?.label === identity?.key && automaticLabel) module.displayLabel = automaticLabel;
    module.records = sortById(module.records);
    module.relations = sortById(module.relations);
    module.scenarios = sortById(module.scenarios);
    module.scenarioIds = module.scenarios.map((item) => item.id);
    module.conflicts = sortById(module.conflicts);
    module.unknowns = module.unknowns.sort((left, right) => codePointCompare(String(left.id || left.content || ""), String(right.id || right.content || "")));
    module.evidencePaths = collectEvidencePaths([...module.records, ...module.relations]);
    module.states = stateCounts(module.records, module.relations, module.conflicts, module.unknowns);
    const cognitions = [...module.records, ...module.relations, ...module.scenarios];
    module.candidateOnly = cognitions.length > 0 && cognitions.every((item) => item.lifecycle === "candidate");
    module.unknownOnly = cognitions.length === 0 && module.unknowns.length > 0;
    return module;
  }).sort((left, right) => codePointCompare(left.moduleId, right.moduleId));

  const projectRecords = currentRecords.filter((record) => (moduleIdsByRecord.get(record.id) || []).length === 0);
  return {
    project: {
      projectId: project.projectId || profile.projectId || "",
      displayName: project.displayName || profile.displayName || "",
      summary: profile.summary || "",
    },
    coverage: {
      paths: normalizedStrings(profile?.coverage?.paths),
      unknowns: currentUnknowns,
    },
    modules: outputModules,
    projectRecords: sortById(projectRecords),
    relations: sortById(currentRelations),
    scenarios: sortById(currentScenarios),
    conflicts: currentConflicts,
    unknowns: currentUnknowns,
  };
}

export { codePointCompare };
