import { readJson } from "./atomic-store.mjs";
import { projectDir } from "./paths.mjs";
import { searchBaseline } from "./baseline.mjs";
import { searchMemories } from "./memories.mjs";
import { searchRelationRecords } from "./relations.mjs";
import { RECALL_MAX_CHARS, RECALL_MAX_ITEMS } from "./constants.mjs";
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

export async function getProjectBrief(projectId, query, home) {
  const profile = await readJson(join(projectDir(projectId, home), "profile.json"));
  const records = [
    ...(await searchBaseline(projectId, "", home)),
    ...(await searchRelationRecords(projectId, "", home)),
    ...(await searchMemories(projectId, "", home)),
  ].map((item) => rank(item, query)).sort((a, b) => b.score - a.score);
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
  return { profile, records: selected, truncated };
}
