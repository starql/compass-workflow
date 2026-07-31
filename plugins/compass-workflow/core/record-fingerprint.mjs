import { createHash } from "node:crypto";
import { canonicalJson } from "./profile.mjs";

function compareCodePoint(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function uniqueSorted(values) {
  const entries = new Map();
  for (const value of values) entries.set(canonicalJson(value), value);
  return [...entries.entries()]
    .sort(([left], [right]) => compareCodePoint(left, right))
    .map(([, value]) => value);
}

function normalizedArray(value, project) {
  return uniqueSorted((Array.isArray(value) ? value : []).map(project));
}

function evidenceProjection(item) {
  return {
    path: item?.path ?? null,
    line: item?.line ?? null,
    note: item?.note ?? null,
    fileHash: item?.fileHash ?? null,
  };
}

function verificationProjection(verification) {
  return {
    status: verification?.status ?? null,
    reason: verification?.reason ?? null,
    requiresReconfirmation: verification?.requiresReconfirmation === true,
    issues: normalizedArray(verification?.issues, (issue) => structuredClone(issue)),
  };
}

function endpointProjection(endpoint) {
  if (!endpoint || typeof endpoint !== "object" || Array.isArray(endpoint)) return null;
  return structuredClone(endpoint);
}

export function recordMutationProjection(record) {
  const projection = {
    schemaVersion: record?.schemaVersion ?? null,
    id: record?.id ?? null,
    projectId: record?.projectId ?? null,
    kind: record?.kind ?? null,
    title: record?.title ?? null,
    content: record?.content ?? null,
    scope: {
      modules: normalizedArray(record?.scope?.modules, (value) => value),
      paths: normalizedArray(record?.scope?.paths, (value) => value),
    },
    authority: record?.authority ?? null,
    lifecycle: record?.lifecycle ?? null,
    revision: record?.revision ?? null,
    evidence: normalizedArray(record?.evidence, evidenceProjection),
    verification: verificationProjection(record?.verification),
  };
  if (record?.kind === "relation") {
    projection.relationType = record.relationType ?? null;
    projection.from = endpointProjection(record.from);
    projection.to = endpointProjection(record.to);
  }
  return projection;
}

export function recordMutationFingerprint(record) {
  return `sha256:${createHash("sha256")
    .update(canonicalJson(recordMutationProjection(record)))
    .digest("hex")}`;
}

export function evidenceStateFingerprint(items = []) {
  return `sha256:${createHash("sha256")
    .update(canonicalJson(uniqueSorted(Array.isArray(items) ? items : [])))
    .digest("hex")}`;
}
