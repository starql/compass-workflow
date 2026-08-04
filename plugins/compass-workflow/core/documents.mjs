import { CompassError } from "./errors.mjs";
import {
  authorityLabel,
  documentStem,
  lifecycleLabel,
  moduleDisplayLabel,
  recordKindLabel,
  relationTypeLabel,
  verificationLabel,
} from "./presentation.mjs";
import { renderBehaviorView } from "./scenario-renderer.mjs";

function compareCodePoints(left, right) {
  const leftPoints = Array.from(String(left), (character) => character.codePointAt(0));
  const rightPoints = Array.from(String(right), (character) => character.codePointAt(0));
  const length = Math.min(leftPoints.length, rightPoints.length);
  for (let index = 0; index < length; index += 1) {
    if (leftPoints[index] !== rightPoints[index]) return leftPoints[index] - rightPoints[index];
  }
  return leftPoints.length - rightPoints.length;
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean).map((value) => String(value)))].sort(compareCodePoints);
}

function text(value) {
  return String(value ?? "").replace(/\r?\n/g, " ").replace(/\s+/g, " ").trim();
}

export function escapeMarkdown(value) {
  return text(value)
    .replaceAll("\\", "\\\\")
    .replace(/([`*_{}\[\]<>|])/g, "\\$1")
    .replace(/^(#{1,6}|>|[-+]|\d+\.)\s/, "\\$1 ");
}

export function escapeMermaid(value) {
  return text(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
    .replace(/[\[\]{}()]/g, (character) => `&#${character.codePointAt(0)};`)
    .replaceAll("|", "&#124;");
}

function moduleId(module) {
  return module?.moduleId || module?.id || "";
}

function moduleKey(module) {
  return text(module?.moduleKey || module?.key || module?.label || moduleId(module));
}

function moduleLabel(module) {
  return text(moduleDisplayLabel(module));
}

function stateCount(module, name) {
  return Number(module?.states?.[name] || 0);
}

function moduleStyle(module) {
  if (stateCount(module, "needsReview") || stateCount(module, "needs-review")) return "needsReview";
  if (module?.unknownOnly || (!stateCount(module, "active") && !stateCount(module, "candidate") && stateCount(module, "unknowns"))) return "unknown";
  if (module?.candidateOnly || (!stateCount(module, "active") && stateCount(module, "candidate"))) return "candidate";
  return "active";
}

function statusLabel(lifecycle) {
  return lifecycleLabel(lifecycle);
}

function recordLabel(record) {
  return text(record?.kind === "relation" ? record.relationType : record?.kind) || "记录";
}

function evidencePaths(record) {
  return uniqueSorted((record?.evidence || []).map((item) => item?.path).filter(Boolean));
}

function allRecords(model) {
  const direct = Array.isArray(model?.records) ? model.records : [];
  const project = Array.isArray(model?.projectRecords) ? model.projectRecords : [];
  const nested = (model?.modules || []).flatMap((item) => item?.records || []);
  const byId = new Map();
  for (const record of [...direct, ...project, ...nested]) {
    if (record?.id) byId.set(record.id, record);
  }
  return [...byId.values()].sort((left, right) => compareCodePoints(left.id, right.id));
}

function recordsForModule(model, module) {
  const records = allRecords(model);
  const byId = new Map(records.map((record) => [record.id, record]));
  const explicit = Array.isArray(module?.records) ? module.records : [];
  const ids = module?.recordIds || [];
  if (explicit.length || ids.length) {
    return [...explicit, ...ids.map((id) => byId.get(id)).filter(Boolean)]
      .filter((record, index, values) => record?.id && values.findIndex((item) => item.id === record.id) === index)
      .sort((left, right) => compareCodePoints(left.id, right.id));
  }
  const keys = new Set([moduleId(module), moduleKey(module), ...(module?.aliases || [])].map((value) => text(value).toLowerCase()));
  return records.filter((record) => (record.scope?.modules || [])
    .some((value) => keys.has(text(value).toLowerCase())));
}

function allRelations(model) {
  const explicit = Array.isArray(model?.relations) ? model.relations : [];
  const nested = (model?.modules || []).flatMap((item) => item?.relations || []);
  const records = allRecords(model).filter((record) => record.kind === "relation");
  const byId = new Map();
  for (const relation of [...explicit, ...nested, ...records]) if (relation?.id) byId.set(relation.id, relation);
  return [...byId.values()].sort((left, right) => compareCodePoints(left.id, right.id));
}

function relationModules(relation) {
  return uniqueSorted([
    ...(relation?.scope?.modules || []),
    relation?.from?.module,
    relation?.to?.module,
  ].map((value) => text(value).toLowerCase()));
}

function relationsForModule(model, module) {
  const relationById = new Map(allRelations(model).map((relation) => [relation.id, relation]));
  const explicit = Array.isArray(module?.relations) ? module.relations : [];
  const ids = module?.relationIds || [];
  if (explicit.length || ids.length) {
    return [...explicit, ...ids.map((id) => relationById.get(id)).filter(Boolean)]
      .filter((relation, index, values) => relation?.id && values.findIndex((item) => item.id === relation.id) === index)
      .sort((left, right) => compareCodePoints(left.id, right.id));
  }
  const keys = new Set([moduleId(module), moduleKey(module), ...(module?.aliases || [])].map((value) => text(value).toLowerCase()));
  return allRelations(model).filter((relation) => relationModules(relation).some((value) => keys.has(value)));
}

function allUnknowns(model) {
  return Array.isArray(model?.unknowns)
    ? model.unknowns
    : (model?.coverage?.unknowns || model?.profile?.coverage?.unknowns || []);
}

function unknownsForModule(model, module) {
  const ids = new Set(module?.unknownIds || []);
  const keys = new Set([moduleId(module), moduleKey(module), ...(module?.aliases || [])].map((value) => text(value).toLowerCase()));
  return allUnknowns(model).filter((unknown) => ids.has(unknown?.id)
    || (unknown?.modules || []).some((value) => keys.has(text(value).toLowerCase())))
    .filter((unknown) => unknown?.status !== "resolved")
    .sort((left, right) => compareCodePoints(left.id || left.content, right.id || right.content));
}

function isCrossRelationForModel(model, relation) {
  const index = new Map();
  for (const module of model?.modules || []) {
    for (const key of [moduleId(module), moduleKey(module), ...(module.aliases || [])]) {
      index.set(text(key).toLowerCase(), moduleId(module));
    }
  }
  const from = index.get(text(relation?.from?.module).toLowerCase());
  const to = index.get(text(relation?.to?.module).toLowerCase());
  return Boolean(from && to && from !== to);
}

function overviewRecordProjection(record, options = {}) {
  return {
    id: record.id,
    title: record.title,
    ...(options.includeRelationShape ? {
      relationType: record.relationType,
      fromModule: record.from?.module,
      toModule: record.to?.module,
    } : {}),
    ...(options.includeContent ? { content: record.content } : {}),
    ...(options.includeState ? {
      authority: record.authority,
      lifecycle: record.lifecycle,
      revision: record.revision,
      verificationStatus: record.verification?.status,
    } : {}),
  };
}

function moduleRecordProjection(record) {
  return {
    id: record.id,
    kind: record.kind,
    title: record.title,
    content: record.content,
    authority: record.authority,
    lifecycle: record.lifecycle,
    revision: record.revision,
    verificationStatus: record.verification?.status,
  };
}

function conflictProjection(conflict) {
  return {
    id: conflict.id,
    status: conflict.status,
    recordIds: uniqueSorted(conflict.recordIds || []),
  };
}

function unknownProjection(unknown) {
  return {
    id: unknown.id,
    content: unknown.content,
  };
}

function overviewSourceProjection(model) {
  const records = allRecords(model);
  const relations = allRelations(model);
  const profile = model?.profile || model?.project || {};
  const projectIds = new Set((model?.projectRecords || []).map((record) => record.id));
  const projectRecords = records.filter((record) => projectIds.has(record.id));
  const crossRelations = relations.filter((relation) => isCrossRelationForModel(model, relation));
  const needsReview = records.filter((record) => record.lifecycle === "needs-review");
  return {
    project: {
      displayName: profile.displayName || "",
      summary: profile.summary || "",
    },
    modules: [...(model?.modules || [])]
      .sort((left, right) => compareCodePoints(moduleId(left), moduleId(right)))
      .map((module) => ({
      moduleId: moduleId(module),
      moduleKey: moduleKey(module),
      label: moduleLabel(module),
      aliases: uniqueSorted(module.aliases || []),
      states: module.states || {},
      candidateOnly: Boolean(module.candidateOnly),
      unknownOnly: Boolean(module.unknownOnly),
    })),
    crossRelations: crossRelations.map((relation) => overviewRecordProjection(relation, {
      includeRelationShape: true,
      includeContent: true,
      includeState: true,
    })),
    projectRecords: projectRecords.filter((record) => record.lifecycle === "active").map((record) => overviewRecordProjection(record, {
      includeContent: true,
      includeState: true,
    })),
    needsReview: needsReview.map((record) => overviewRecordProjection(record, {
      includeContent: true,
      includeState: true,
    })),
    conflicts: effectiveOpenConflicts(model, [...records, ...relations]).map(conflictProjection),
    observedPaths: uniqueSorted(model?.observedPaths || model?.coverage?.paths || profile?.coverage?.paths || []),
    globalUnknowns: allUnknowns(model)
      .filter((unknown) => !(unknown?.modules || []).length && unknown?.status !== "resolved")
      .map(unknownProjection),
    sourceIndex: [...records, ...relations].map((record) => overviewRecordProjection(record)),
  };
}

function moduleSourceProjection(model, module) {
  const records = currentRecords(recordsForModule(model, module));
  const relations = currentRecords(relationsForModule(model, module));
  return {
    module: {
      moduleId: moduleId(module),
      label: moduleLabel(module),
    },
    records: records.map(moduleRecordProjection),
    relations: relations.map(moduleRecordProjection),
    conflicts: effectiveOpenConflicts(model, [...records, ...relations], module.conflicts || []).map(conflictProjection),
    unknowns: unknownsForModule(model, module).map(unknownProjection),
    evidencePaths: uniqueSorted([
      ...(module.evidencePaths || []),
      ...records.flatMap(evidencePaths),
    ]),
  };
}

function currentRecords(records) {
  return records.filter((record) => ["active", "candidate", "needs-review"].includes(record?.lifecycle));
}

function scenarioPresentationProfile(model) {
  return {
    modules: (model?.modules || []).map((module) => ({
      id: moduleId(module),
      label: moduleLabel(module),
    })),
  };
}

function effectiveOpenConflicts(model, records, additionalConflicts = []) {
  const current = new Set(currentRecords(records).map((record) => record.id));
  const conflicts = new Map();
  for (const conflict of [...(model?.conflicts || []), ...additionalConflicts]) {
    if (conflict?.id) conflicts.set(conflict.id, conflict);
  }
  return [...conflicts.values()].filter((conflict) => conflict?.status === "open"
    && (conflict.recordIds || []).filter((id) => current.has(id)).length >= 2)
    .sort((left, right) => compareCodePoints(left.id, right.id));
}

function renderRecordList(records, empty, options = {}) {
  if (!records.length) return [`- ${empty}`];
  return records.map((record, index) => {
    const title = record.title || record.content || "未命名记录";
    if (options.compact) return `${index + 1}. ${escapeMarkdown(title)}`;
    const verification = record?.verification?.status ? `；验证：${escapeMarkdown(verificationLabel(record.verification.status))}` : "";
    const revision = record?.revision === undefined ? "" : `；版本：${escapeMarkdown(record.revision)}`;
    const detail = options.includeContent !== false && record.content && record.content !== title
      ? `：${escapeMarkdown(record.content)}`
      : "";
    const kind = record.kind === "relation" || record.relationType
      ? `${recordKindLabel(record)}（${relationTypeLabel(record.relationType)}）`
      : recordKindLabel(record);
    return `${index + 1}. **${escapeMarkdown(title)}**${detail}（${escapeMarkdown(kind)}；${escapeMarkdown(authorityLabel(record.authority))}；${statusLabel(record.lifecycle)}${revision}${verification}）`;
  });
}

function renderRecordIndex(records, empty = "尚无技术索引。") {
  if (!records.length) return [`- ${empty}`];
  return [
    "| 标题 | 类型 | 状态 | 记录号 |",
    "| --- | --- | --- | --- |",
    ...records.map((record) => `| ${escapeMarkdown(record.title || record.content || "未命名记录")} | ${escapeMarkdown(recordKindLabel(record))} | ${statusLabel(record.lifecycle)} | \`${String(record.id).replaceAll("`", "\\`")}\` |`),
  ];
}

function uniqueDocumentPaths(items, directory, labelFor, fallback) {
  const used = new Set();
  const paths = new Map();
  for (const item of items) {
    const id = item.id || moduleId(item);
    const stem = documentStem(labelFor(item), fallback);
    let outputPath = `${directory}/${stem}.md`;
    let suffix = 2;
    while (used.has(outputPath)) {
      outputPath = `${directory}/${stem}-${suffix}.md`;
      suffix += 1;
    }
    used.add(outputPath);
    paths.set(id, outputPath);
  }
  return paths;
}

function moduleDocumentPaths(modules) {
  return uniqueDocumentPaths(modules, "模块认知", moduleLabel, "未命名模块");
}

function scenarioDocumentPaths(scenarios) {
  return uniqueDocumentPaths(scenarios, "行为场景", (item) => item.title, "未命名场景");
}

function renderMermaid(model) {
  const modules = [...(model?.modules || [])].sort((left, right) => compareCodePoints(moduleId(left), moduleId(right)));
  const nodeIds = new Map(modules.map((item, index) => [moduleId(item), `module_${index + 1}`]));
  const index = new Map();
  for (const item of modules) {
    for (const key of [moduleId(item), moduleKey(item), ...(item.aliases || [])]) index.set(text(key).toLowerCase(), moduleId(item));
  }
  const crossRelations = allRelations(model).filter((relation) => {
    const from = index.get(text(relation?.from?.module).toLowerCase());
    const to = index.get(text(relation?.to?.module).toLowerCase());
    return from && to && from !== to;
  });
  const lines = ["```mermaid", "flowchart LR"];
  for (const item of modules) lines.push(`  ${nodeIds.get(moduleId(item))}["${escapeMermaid(moduleLabel(item))}"]`);
  crossRelations.forEach((relation, indexPosition) => {
    const from = index.get(text(relation.from?.module).toLowerCase());
    const to = index.get(text(relation.to?.module).toLowerCase());
    lines.push(`  ${nodeIds.get(from)} -->|"${escapeMermaid(`${relationTypeLabel(relation.relationType)} · ${statusLabel(relation.lifecycle)}`)}"| ${nodeIds.get(to)}`);
    const style = relation.lifecycle === "needs-review"
      ? "stroke:#c53030,stroke-width:3px,stroke-dasharray:3 3"
      : relation.lifecycle === "candidate"
        ? "stroke:#b7791f,stroke-width:2px,stroke-dasharray:5 4"
        : "stroke:#2f855a,stroke-width:2px";
    lines.push(`  linkStyle ${indexPosition} ${style}`);
  });
  lines.push("  classDef active fill:#e6fffa,stroke:#2f855a,color:#1a202c");
  lines.push("  classDef candidate fill:#fffaf0,stroke:#b7791f,color:#1a202c,stroke-dasharray:5 4");
  lines.push("  classDef needsReview fill:#fff5f5,stroke:#c53030,color:#1a202c,stroke-width:2px");
  lines.push("  classDef unknown fill:#f7fafc,stroke:#718096,color:#1a202c,stroke-dasharray:2 3");
  for (const item of modules) lines.push(`  class ${nodeIds.get(moduleId(item))} ${moduleStyle(item)}`);
  lines.push("```");
  return { markdown: lines.join("\n"), crossRelations };
}

function moduleLink(module, outputPaths) {
  return `[${escapeMarkdown(moduleLabel(module))}](${outputPaths.get(moduleId(module))})`;
}

export function renderProjectOverview(model) {
  const profile = model?.profile || model?.project || {};
  const modules = [...(model?.modules || [])].sort((left, right) => compareCodePoints(moduleId(left), moduleId(right)));
  const records = allRecords(model);
  const relations = allRelations(model);
  const projectRecords = Array.isArray(model?.projectRecords)
    ? model.projectRecords
    : records.filter((record) => !(record.scope?.modules || []).length && record.kind !== "relation");
  const { markdown: mermaid, crossRelations } = renderMermaid(model);
  const observedPaths = uniqueSorted(model?.observedPaths || model?.coverage?.paths || profile?.coverage?.paths || []);
  const globalUnknowns = allUnknowns(model).filter((unknown) => !(unknown?.modules || []).length && unknown?.status !== "resolved");
  const conflicts = effectiveOpenConflicts(model, [...records, ...relations]);
  const modulePaths = moduleDocumentPaths(modules);
  const scenarios = (model?.scenarios || []).filter((item) => !item.candidate);
  const scenarioPaths = scenarioDocumentPaths(scenarios);
  const recordById = new Map([...records, ...relations].map((record) => [record.id, record]));
  const lines = [
    `# ${escapeMarkdown(profile.displayName || "当前项目")} 项目认知总览`,
    "",
    "> 本页由罗盘权威记录派生，可随时重建；状态如实区分当前、待确认、待复核、冲突与未知。",
    "",
    "## 项目画像",
    "",
    profile.summary ? escapeMarkdown(profile.summary) : "- 尚无项目摘要。",
    "",
    "## 模块骨架",
    "",
    mermaid,
    "",
    "## 跨模块关系",
    "",
    ...renderRecordList(crossRelations, "尚无已记录的跨模块关系。"),
    "",
    "## 模块认知状态",
    "",
    "| 模块 | 当前 | 待确认 | 待复核 | 冲突 | 未知 |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...(modules.length ? modules.map((item) => `| ${moduleLink(item, modulePaths)} | ${stateCount(item, "active")} | ${stateCount(item, "candidate")} | ${stateCount(item, "needsReview") || stateCount(item, "needs-review")} | ${stateCount(item, "conflicts")} | ${stateCount(item, "unknowns")} |`) : ["| - | 0 | 0 | 0 | 0 | 0 |"]),
    "",
    "## 项目级事实与经验",
    "",
    ...renderRecordList(projectRecords.filter((record) => record.lifecycle === "active"), "尚无项目级当前事实或经验。"),
    "",
    "## 行为场景",
    "",
    ...(scenarios.length ? scenarios.map((item) => `- [${escapeMarkdown(item.title)}](${scenarioPaths.get(item.id)}) · ${statusLabel(item.lifecycle)} · 版本 ${item.revision}`) : ["- 暂无正式行为场景。"]),
    "",
    "## 冲突与待复核",
    "",
    ...renderRecordList(records.filter((record) => record.lifecycle === "needs-review"), "暂无待复核记录。"),
    ...conflicts.map((conflict) => `- 存在认知冲突：${escapeMarkdown((conflict.recordIds || []).map((id) => recordById.get(id)?.title || "未命名记录").join("；"))}`),
    "",
    "## 已观察范围",
    "",
    "> 历史观察范围，不代表当前仍已验证，也不代表项目覆盖完整。",
    ...(observedPaths.length ? observedPaths.map((path) => `- ${escapeMarkdown(path)}`) : ["- 尚未记录已观察路径。"]),
    "",
    "## 未知区域",
    "",
    ...(globalUnknowns.length ? globalUnknowns.map((unknown) => `- ${escapeMarkdown(unknown.content)}`) : ["- 暂无项目级未知区域。"]),
    "",
    "## 来源索引",
    "",
    ...renderRecordIndex(
      [...records, ...relations].sort((left, right) => compareCodePoints(left.id, right.id)),
      "尚无可索引记录。",
    ),
    "",
    "## 导航",
    "",
    ...(modules.length ? modules.map((item) => `- 查看 ${moduleLink(item, modulePaths)}模块认知`) : ["- 尚无可查看的模块认知页。"]),
    "",
  ];
  return lines.join("\n");
}

export function renderModuleDocument(model, requestedModule) {
  const modules = model?.modules || [];
  const requested = typeof requestedModule === "string" ? requestedModule : moduleId(requestedModule);
  const module = typeof requestedModule === "object" && requestedModule
    ? requestedModule
    : modules.find((item) => [moduleId(item), moduleKey(item), ...(item.aliases || [])]
      .some((value) => text(value).toLowerCase() === text(requested).toLowerCase()));
  if (!module) throw new CompassError("record_not_found", "未找到模块认知页。", { module: requested });
  const records = currentRecords(recordsForModule(model, module));
  const relations = currentRecords(relationsForModule(model, module));
  const facts = records.filter((record) => record.kind === "baseline-fact" && record.lifecycle === "active");
  const experiences = records.filter((record) => record.kind === "experience" && record.lifecycle === "active");
  const candidates = records.filter((record) => record.lifecycle === "candidate");
  const review = records.filter((record) => record.lifecycle === "needs-review");
  const unknowns = unknownsForModule(model, module);
  const conflicts = effectiveOpenConflicts(model, [...records, ...relations], module.conflicts || []);
  const paths = uniqueSorted([...(module.evidencePaths || []), ...records.flatMap(evidencePaths)]);
  const scenarios = (module.scenarios || []).filter((item) => !item.candidate);
  const lines = [
    `# ${escapeMarkdown(moduleLabel(module))} 模块认知`,
    "",
    "> 本页仅渲染已有权威记录及其当前状态；机器身份保存在派生清单中。",
    "",
    "## 当前事实",
    "",
    ...renderRecordList(facts, candidates.length ? "当前只有待确认记录或尚无正式事实。" : "尚无正式事实。"),
    "",
    "## 关系视图",
    "",
    ...renderRecordList(relations, "尚无已记录关系。"),
    "",
    "## 经验、决策与约束",
    "",
    ...renderRecordList(experiences, "尚无当前经验、决策或约束。"),
    "",
    "## 行为场景",
    "",
    ...(scenarios.length ? scenarios.map((item) => `- ${escapeMarkdown(item.title)} · ${statusLabel(item.lifecycle)}`) : ["- 暂无关联行为场景。"]),
    "",
    "## 待确认认知",
    "",
    ...renderRecordList(candidates, "暂无待确认认知。"),
    "",
    "## 待复核与冲突",
    "",
    ...renderRecordList(review, "暂无待复核记录。"),
    ...conflicts.map((conflict) => `- 存在认知冲突：${escapeMarkdown((conflict.recordIds || []).map((id) => [...records, ...relations].find((record) => record.id === id)?.title || "未命名记录").join("；"))}`),
    "",
    "## 证据路径",
    "",
    ...(paths.length ? paths.map((path) => `- ${escapeMarkdown(path)}`) : ["- 暂无文件证据路径。"]),
    "",
    "## 未知区域",
    "",
    ...(unknowns.length ? unknowns.map((unknown) => `- ${escapeMarkdown(unknown.content)}`) : ["- 暂无该模块的明确未知区域。"]),
    "",
    "## 技术索引",
    "",
    ...renderRecordIndex([...records, ...relations].sort((left, right) => compareCodePoints(left.id, right.id))),
    "",
    "## 导航",
    "",
    "- [查看项目认知总览](../项目认知总览.md)",
    "",
  ];
  return lines.join("\n");
}

export function planProjectDocuments(model) {
  const modules = [...(model?.modules || [])].sort((left, right) => compareCodePoints(moduleId(left), moduleId(right)));
  const scenarios = (model?.scenarios || []).filter((scenario) => !scenario.candidate);
  const modulePaths = moduleDocumentPaths(modules);
  const scenarioPaths = scenarioDocumentPaths(scenarios);
  return [
    {
      sectionId: "overview",
      documentType: "overview",
      outputPath: "项目认知总览.md",
      sourceKeys: uniqueSorted(["profile:displayName", "profile:summary", "profile:modules", "coverage:paths", ...allRecords(model).map((record) => `record:${record.id}`), ...allRelations(model).map((relation) => `record:${relation.id}`), ...allUnknowns(model).map((unknown) => `unknown:${unknown.id}`), ...(model?.conflicts || []).map((conflict) => `conflict:${conflict.id}`)]),
      sourceProjection: overviewSourceProjection(model),
      markdown: renderProjectOverview(model),
    },
    ...modules.map((module) => ({
      sectionId: `module:${moduleId(module)}`,
      documentType: "module",
      moduleId: moduleId(module),
      outputPath: modulePaths.get(moduleId(module)),
      sourceKeys: uniqueSorted([
        "profile:modules",
        ...recordsForModule(model, module).map((record) => `record:${record.id}`),
        ...relationsForModule(model, module).map((relation) => `record:${relation.id}`),
        ...unknownsForModule(model, module).map((unknown) => `unknown:${unknown.id}`),
      ]),
      sourceProjection: moduleSourceProjection(model, module),
      markdown: renderModuleDocument(model, module),
    })),
    ...scenarios.map((scenario) => ({
      sectionId: `scenario:${scenario.id}`,
      documentType: "scenario",
      outputPath: scenarioPaths.get(scenario.id),
      sourceKeys: uniqueSorted([
        `scenario:${scenario.id}`,
        ...(scenario.participants || []).filter((item) => item.type === "module").map((item) => `module:${item.moduleId}`),
        ...(scenario.steps || []).flatMap((step) => [step.relationId && `record:${step.relationId}`, ...(step.evidence || []).map((item) => `evidence:${item.path}`)]),
      ]),
      sourceProjection: {
        scenario,
        moduleLabels: scenarioPresentationProfile(model).modules
          .filter((module) => (scenario.participants || []).some((item) => item.type === "module" && item.moduleId === module.id)),
      },
      markdown: renderBehaviorView(scenario, scenarioPresentationProfile(model)).markdown,
    })),
  ];
}
