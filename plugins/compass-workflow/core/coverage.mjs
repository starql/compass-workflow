import { createHash } from "node:crypto";
import { CompassError } from "./errors.mjs";
import { canonicalJson } from "./profile.mjs";

function compareCodePoint(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function normalize(value) {
  return String(value || "").normalize("NFKC").trim();
}

function normalizePath(value) {
  const path = normalize(value).replaceAll("\\", "/");
  if (!path || path.startsWith("/") || path.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new CompassError("invalid_input", "coverage 路径必须是项目内相对路径。", { path: value });
  }
  return path;
}

function normalizeModule(value) {
  return normalize(value).toLowerCase();
}

function unknownId(content, modules, paths) {
  return `unknown_${createHash("sha256").update(canonicalJson([content, modules, paths])).digest("hex").slice(0, 20)}`;
}

export function normalizeCoverage(coverage = {}) {
  const rawUnknowns = Array.isArray(coverage.unknowns) ? coverage.unknowns : [];
  const unknowns = rawUnknowns.map((item) => {
    if (typeof item === "string") {
      const content = normalize(item);
      return content ? {
        id: unknownId(content, [], []), content, modules: [], paths: [], status: "open",
        createdAt: null, updatedAt: null, resolvedAt: null,
      } : null;
    }
    if (!item || typeof item !== "object") return null;
    const content = normalize(item.content);
    if (!content) return null;
    const modules = [...new Set((item.modules || []).map(normalizeModule).filter(Boolean))].sort(compareCodePoint);
    const paths = [...new Set((item.paths || []).map(normalizePath))].sort(compareCodePoint);
    return {
      id: typeof item.id === "string" && item.id ? item.id : unknownId(content, modules, paths),
      content,
      modules,
      paths,
      status: item.status === "resolved" ? "resolved" : "open",
      createdAt: item.createdAt || null,
      updatedAt: item.updatedAt || null,
      resolvedAt: item.resolvedAt || null,
    };
  }).filter(Boolean);
  return {
    schemaVersion: 1,
    status: "partial",
    paths: [...new Set((coverage.paths || []).map(normalizePath))].sort(compareCodePoint),
    unknowns: [...new Map(unknowns.map((item) => [item.id, item])).values()].sort((left, right) => compareCodePoint(left.id, right.id)),
  };
}

export function updateCoverage(profile, input = {}) {
  const current = normalizeCoverage(profile.coverage);
  const observedPaths = Array.isArray(input.observedPaths) ? input.observedPaths : [];
  const unknownInput = Array.isArray(input.unknowns) ? input.unknowns : [];
  const resolved = new Set(Array.isArray(input.resolvedUnknownIds) ? input.resolvedUnknownIds : []);
  const now = new Date().toISOString();
  const unknowns = new Map(current.unknowns.map((item) => [item.id, item]));
  for (const item of unknownInput) {
    if (!item || typeof item !== "object") throw new CompassError("invalid_input", "unknown 必须是对象。");
    const content = normalize(item.content);
    if (!content) throw new CompassError("invalid_input", "unknown 缺少 content。");
    const modules = [...new Set((item.modules || []).map(normalizeModule).filter(Boolean))].sort(compareCodePoint);
    const paths = [...new Set((item.paths || []).map(normalizePath))].sort(compareCodePoint);
    const id = unknownId(content, modules, paths);
    const old = unknowns.get(id);
    unknowns.set(id, {
      id, content, modules, paths, status: "open",
      createdAt: old?.createdAt || now, updatedAt: now, resolvedAt: null,
    });
  }
  for (const id of resolved) {
    const unknown = unknowns.get(id);
    if (unknown) unknowns.set(id, { ...unknown, status: "resolved", updatedAt: now, resolvedAt: now });
  }
  profile.coverage = {
    schemaVersion: 1,
    status: "partial",
    paths: [...new Set([...current.paths, ...observedPaths.map(normalizePath)])].sort(compareCodePoint),
    unknowns: [...unknowns.values()].sort((left, right) => compareCodePoint(left.id, right.id)),
  };
  return profile.coverage;
}
