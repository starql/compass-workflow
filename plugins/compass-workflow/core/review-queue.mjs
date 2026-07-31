import { CompassError } from "./errors.mjs";
import { recordMutationFingerprint } from "./record-fingerprint.mjs";

export const REVIEW_MAX_CHARS = 6000;
const DEFAULT_LIMIT = 12;
const MAX_LIMIT = 50;

function compareCodePoints(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function normalize(value) {
  return String(value || "").normalize("NFKC").trim().toLowerCase();
}

function terms(query) {
  return normalize(query).split(/\s+/).filter(Boolean);
}

function uniqueSorted(values) {
  return [...new Set(values.filter(Boolean))].sort(compareCodePoints);
}

function recordModules(record) {
  return uniqueSorted([
    ...(record?.scope?.modules || []),
    record?.from?.module,
    record?.to?.module,
  ].map(normalize));
}

function rankReviewRecord(record, query) {
  const words = terms(query);
  let score = 0;
  const reasons = [];
  const modules = (record.scope?.modules || []).map(normalize);
  const paths = (record.scope?.paths || []).map(normalize);
  const title = normalize(record.title);
  const content = normalize(record.content);
  if (words.some((word) => modules.some((value) => value === word))) {
    score += 40;
    reasons.push("模块精确匹配");
  }
  if (words.some((word) => paths.some((value) => value.startsWith(word)))) {
    score += 30;
    reasons.push("路径前缀匹配");
  }
  if (words.some((word) => title.includes(word))) {
    score += 20;
    reasons.push("标题关键词匹配");
  }
  if (words.some((word) => content.includes(word))) {
    score += 10;
    reasons.push("正文关键词匹配");
  }
  if (record.lifecycle === "active") score += 8;
  if (record.authority === "user-confirmed") score += 6;
  if (record.authority === "evidence-supported") score += 4;
  if (record.lifecycle === "needs-review") score -= 20;
  if (record.lifecycle === "candidate") score -= 8;
  return { score, reasons };
}

function matchesQuery(record, query, ranking) {
  if (!terms(query).length) return true;
  return ranking.reasons.length > 0;
}

function normalizeLimit(limit) {
  if (limit === undefined || limit === null) return DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new CompassError("invalid_input", `复核队列 limit 必须是 ${1} 到 ${MAX_LIMIT} 的整数。`);
  }
  return limit;
}

function filterFingerprint(query, module) {
  return recordMutationFingerprint({
    schemaVersion: 1,
    id: "review_queue",
    projectId: "review_queue",
    kind: "baseline-fact",
    title: normalize(query),
    content: normalize(module),
    scope: { modules: [], paths: [] },
    authority: "ai-inferred",
    lifecycle: "candidate",
    revision: 1,
    evidence: [],
    verification: { status: "not-applicable", issues: [] },
  });
}

function encodeCursor(value) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decodeCursor(cursor, expectedFilterFingerprint) {
  if (cursor === undefined || cursor === null || cursor === "") return null;
  if (typeof cursor !== "string") {
    throw new CompassError("invalid_input", "复核队列 cursor 无效。");
  }
  try {
    const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (
      !decoded
      || decoded.filterFingerprint !== expectedFilterFingerprint
      || typeof decoded.last?.score !== "number"
      || typeof decoded.last?.updatedAt !== "string"
      || typeof decoded.last?.id !== "string"
    ) {
      throw new Error("invalid cursor");
    }
    return decoded.last;
  } catch {
    throw new CompassError("invalid_input", "复核队列 cursor 无效或与当前过滤条件不匹配。");
  }
}

function compareItems(left, right) {
  return right.score - left.score
    || compareCodePoints(right.updatedAt, left.updatedAt)
    || compareCodePoints(left.recordId, right.recordId);
}

function candidateIdsFor(record, candidates) {
  return uniqueSorted((candidates || [])
    .filter((candidate) => candidate?.targetRecordId === record.id && candidate.status === "candidate")
    .map((candidate) => candidate.id));
}

function dependencySectionIds(record, dependencies) {
  return uniqueSorted(dependencies?.[`record:${record.id}`] || []);
}

function toReviewItem(record, ranking, dependencies, candidates) {
  return {
    recordId: record.id,
    kind: record.kind,
    revision: record.revision,
    baseFingerprint: recordMutationFingerprint(record),
    title: record.title,
    content: record.content,
    scope: {
      modules: [...(record.scope?.modules || [])],
      paths: [...(record.scope?.paths || [])],
    },
    verification: structuredClone(record.verification || {}),
    evidence: structuredClone(record.evidence || []),
    affectedSectionIds: dependencySectionIds(record, dependencies),
    existingCandidateIds: candidateIdsFor(record, candidates),
    score: ranking.score,
    updatedAt: String(record.updatedAt || ""),
  };
}

/**
 * 从已读取的正式记录派生复核队列。调用方负责 stale review 和文档清单读取，
 * 因此此函数没有文件系统副作用。
 */
export function buildReviewQueue({
  records = [],
  query = "",
  module,
  dependencies = {},
  candidates = [],
  limit,
  cursor,
  warnings = [],
} = {}) {
  const resolvedLimit = normalizeLimit(limit);
  const normalizedModule = normalize(module);
  const cursorFingerprint = filterFingerprint(query, normalizedModule);
  const last = decodeCursor(cursor, cursorFingerprint);
  const ranked = records
    .filter((record) => record?.lifecycle === "needs-review" && !record?.candidate)
    .filter((record) => !normalizedModule || recordModules(record).includes(normalizedModule))
    .map((record) => ({ record, ranking: rankReviewRecord(record, query) }))
    .filter(({ record, ranking }) => matchesQuery(record, query, ranking))
    .map(({ record, ranking }) => toReviewItem(record, ranking, dependencies, candidates))
    .sort(compareItems);

  let start = 0;
  if (last) {
    const index = ranked.findIndex((item) => (
      item.score === last.score
      && item.updatedAt === last.updatedAt
      && item.recordId === last.id
    ));
    if (index < 0) {
      throw new CompassError("invalid_input", "复核队列 cursor 对应的记录已变化，请重新获取队列。");
    }
    start = index + 1;
  }

  const remaining = ranked.slice(start);
  const items = [];
  let chars = 0;
  let truncatedReason = null;
  for (const item of remaining) {
    if (items.length >= resolvedLimit) {
      truncatedReason = "limit";
      break;
    }
    const size = JSON.stringify(item).length;
    if (items.length && chars + size > REVIEW_MAX_CHARS) {
      truncatedReason = "character_budget";
      break;
    }
    items.push(item);
    chars += size;
  }
  const truncated = Boolean(truncatedReason);
  const lastItem = items.at(-1);
  return {
    items: items.map(({ updatedAt: _updatedAt, ...item }) => item),
    reviewed: records.length,
    matched: ranked.length,
    truncated,
    truncatedReason,
    nextCursor: truncated && lastItem
      ? encodeCursor({
        filterFingerprint: cursorFingerprint,
        last: { score: lastItem.score, updatedAt: lastItem.updatedAt, id: lastItem.recordId },
      })
      : null,
    warnings: [...warnings],
  };
}

export const reviewQueueInternals = {
  decodeCursor,
  filterFingerprint,
  rankReviewRecord,
};
