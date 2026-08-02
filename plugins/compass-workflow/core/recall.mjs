import { readJson } from "./atomic-store.mjs";
import { projectDir } from "./paths.mjs";
import { searchBaseline } from "./baseline.mjs";
import { searchMemories } from "./memories.mjs";
import { searchRelationRecords } from "./relations.mjs";
import { searchScenarioRecords } from "./scenarios.mjs";
import { RECALL_MAX_CHARS, RECALL_MAX_ITEMS } from "./constants.mjs";
import { buildCognitiveModel, codePointCompare } from "./cognitive-model.mjs";
import { join } from "node:path";

function terms(query) {
  return String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
}

function rank(record, query) {
  const words = terms(query);
  let score = 0;
  const reasons = [];
  if (words.some((word) => (record.scope?.modules || []).some((value) => value.toLowerCase() === word))) { score += 40; reasons.push("模块精确匹配"); }
  if (words.some((word) => (record.scope?.paths || []).some((value) => value.toLowerCase().startsWith(word)))) { score += 30; reasons.push("路径前缀匹配"); }
  if (words.some((word) => record.title.toLowerCase().includes(word))) { score += 20; reasons.push("标题关键词匹配"); }
  if (words.some((word) => record.content.toLowerCase().includes(word))) { score += 10; reasons.push("正文关键词匹配"); }
  if (record.lifecycle === "active") score += 8;
  if (record.authority === "user-confirmed") score += 6;
  if (record.authority === "evidence-supported") score += 4;
  if (record.lifecycle === "needs-review") score -= 20;
  if (record.lifecycle === "candidate") score -= 8;
  return { ...record, matchReasons: reasons, score };
}

function compareRankedRecords(left, right) {
  // 已确认认知在候选命中更具体时仍优先展示，避免候选掩盖当前事实。
  if (left.lifecycle === "active" && right.candidate) return -1;
  if (left.candidate && right.lifecycle === "active") return 1;
  return right.score - left.score || codePointCompare(left.id, right.id);
}

function documentHints(project, profile, records) {
  const model = buildCognitiveModel({
    project,
    profile,
    baseline: records.filter((item) => item.kind === "baseline-fact"),
    relations: records.filter((item) => item.kind === "relation"),
    scenarios: records.filter((item) => item.kind === "scenario"),
    memories: records.filter((item) => item.kind === "experience"),
  });
  const order = new Map(records.map((record, index) => [record.id, index]));
  return model.modules
    .map((module) => {
      const related = [...module.records, ...module.relations]
        .sort((left, right) => (order.get(left.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(right.id) ?? Number.MAX_SAFE_INTEGER));
      if (!related.length) return null;
      return {
        moduleId: module.moduleId,
        moduleKey: module.moduleKey,
        label: module.label,
        reason: related[0].matchReasons?.join("、") || "与召回记录范围相交",
        order: order.get(related[0].id) ?? Number.MAX_SAFE_INTEGER,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.order - right.order || codePointCompare(left.moduleKey, right.moduleKey))
    .slice(0, 3)
    .map(({ order: _order, ...hint }) => hint);
}

export async function getProjectBrief(projectId, query, home, project = {}) {
  const profile = await readJson(join(projectDir(projectId, home), "profile.json"));
  const records = [
    ...(await searchBaseline(projectId, "", home)),
    ...(await searchRelationRecords(projectId, "", home)),
    ...(await searchScenarioRecords(projectId, "", home)),
    ...(await searchMemories(projectId, "", home)),
  ].map((item) => rank(item, query)).sort(compareRankedRecords);
  const selected = [];
  let chars = 0;
  let truncated = records.length > RECALL_MAX_ITEMS;
  for (const record of records.slice(0, RECALL_MAX_ITEMS)) {
    const size = JSON.stringify(record).length;
    if (chars + size > RECALL_MAX_CHARS) {
      truncated = true;
      break;
    }
    selected.push(record);
    chars += size;
  }
  return {
    profile,
    records: selected,
    documentHints: documentHints({ projectId, ...project }, profile, selected),
    scenarioHints: records.filter((item) => item.kind === "scenario").slice(0, 3).map((item) => ({ scenarioId: item.id, title: item.title, lifecycle: item.lifecycle, suggestedCall: item.candidate ? { tool: "list_candidates", arguments: {} } : { tool: "get_behavior_view", arguments: { id: item.id } } })),
    truncated,
  };
}
