import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { CompassError } from "./errors.mjs";
import { evidenceStateFingerprint } from "./record-fingerprint.mjs";

const execFileAsync = promisify(execFile);

function isInside(root, target) {
  const value = relative(root, target);
  return value === "" || (!value.startsWith(`..${sep}`) && value !== ".." && !isAbsolute(value));
}

function normalizeRelativePath(root, input) {
  if (typeof input !== "string" || !input.trim() || isAbsolute(input)) {
    throw new CompassError("invalid_input", "证据路径必须是项目根目录内的相对路径。");
  }
  const target = resolve(root, input);
  if (!isInside(resolve(root), target)) {
    throw new CompassError("invalid_input", "证据路径超出项目根目录。", { path: input });
  }
  return { target, path: relative(resolve(root), target).split(sep).join("/") || "." };
}

async function hashFile(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return `sha256:${hash.digest("hex")}`;
}

async function gitCommit(root) {
  try {
    const result = await execFileAsync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
    return result.stdout.trim() || null;
  } catch {
    return null;
  }
}

async function gitPathDirty(root, path) {
  try {
    const result = await execFileAsync(
      "git",
      ["status", "--porcelain", "--", path],
      { cwd: root, encoding: "utf8" },
    );
    return Boolean(result.stdout.trim());
  } catch {
    return null;
  }
}

async function inspectPath(root, input, rejectInvalid) {
  let normalized;
  try {
    normalized = normalizeRelativePath(root, input);
    const [canonicalRoot, canonicalTarget, info] = await Promise.all([
      realpath(root),
      realpath(normalized.target),
      stat(normalized.target),
    ]);
    if (!isInside(canonicalRoot, canonicalTarget)) {
      throw new CompassError("invalid_input", "证据路径通过符号链接指向项目外部。", { path: input });
    }
    return {
      path: normalized.path,
      isFile: info.isFile(),
      fileHash: info.isFile() ? await hashFile(canonicalTarget) : null,
    };
  } catch (error) {
    if (rejectInvalid) {
      if (error instanceof CompassError) throw error;
      if (error.code === "ENOENT") {
        throw new CompassError("invalid_input", "证据路径不存在。", { path: input });
      }
      throw new CompassError("invalid_input", "无法读取证据路径。", { path: input });
    }
    if (error instanceof CompassError) return { issue: { type: "invalid-path", path: input } };
    if (error.code === "ENOENT") return { issue: { type: "missing-path", path: input } };
    return { issue: { type: "unreadable-path", path: input } };
  }
}

export async function captureEvidenceSnapshots(root, evidence = []) {
  if (!Array.isArray(evidence)) throw new CompassError("invalid_input", "evidence 必须是数组。");
  const commit = evidence.some((item) => item?.path) ? await gitCommit(root) : null;
  const dirtyByPath = new Map();
  const result = [];
  for (const item of evidence) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new CompassError("invalid_input", "证据项必须是对象。");
    }
    if (!item.path) {
      result.push({ ...item });
      continue;
    }
    const inspected = await inspectPath(root, item.path, true);
    if (!dirtyByPath.has(inspected.path)) {
      dirtyByPath.set(
        inspected.path,
        commit === null ? null : await gitPathDirty(root, inspected.path),
      );
    }
    const snapshot = {
      ...item,
      path: inspected.path,
      gitCommit: commit,
      dirty: dirtyByPath.get(inspected.path),
    };
    if (inspected.fileHash) snapshot.fileHash = inspected.fileHash;
    else delete snapshot.fileHash;
    result.push(snapshot);
  }
  return result;
}

export async function refreshEvidenceGitMetadata(root, evidence = []) {
  const commit = evidence.some((item) => item?.path) ? await gitCommit(root) : null;
  const dirtyByPath = new Map();
  const result = [];
  for (const item of evidence) {
    if (!item?.path) {
      result.push({ ...item });
      continue;
    }
    const normalized = normalizeRelativePath(root, item.path);
    if (!dirtyByPath.has(normalized.path)) {
      dirtyByPath.set(
        normalized.path,
        commit === null ? null : await gitPathDirty(root, normalized.path),
      );
    }
    result.push({
      ...item,
      path: normalized.path,
      gitCommit: commit,
      dirty: dirtyByPath.get(normalized.path),
    });
  }
  return result;
}

export async function verifyEvidenceSnapshots(root, evidence = [], options = {}) {
  const issues = [];
  const observed = [];
  for (const item of evidence) {
    if (!item?.path) continue;
    const inspected = await inspectPath(root, item.path, false);
    if (inspected.issue) {
      issues.push(inspected.issue);
      observed.push({ path: item.path, issue: inspected.issue.type });
      continue;
    }
    if (item.fileHash && inspected.fileHash !== item.fileHash) {
      issues.push({ type: "content-changed", path: inspected.path });
    }
    observed.push({
      path: inspected.path,
      expectedFileHash: item.fileHash ?? null,
      observedFileHash: inspected.fileHash ?? null,
    });
  }
  const missing = issues.some((issue) => issue.type === "missing-path");
  const unreadable = issues.some((issue) => issue.type === "unreadable-path" || issue.type === "invalid-path");
  const changed = issues.some((issue) => issue.type === "content-changed");
  const status = unreadable ? "unknown" : issues.length ? "stale" : "verified";
  const reason = unreadable
    ? "EvidenceUnreadable"
    : missing
      ? "FileMissing"
      : changed
        ? "FileHashChanged"
        : "EvidenceMatches";
  const message = unreadable
    ? "当前无法读取证据路径"
    : missing
      ? "保存的证据路径不存在"
      : changed
        ? "保存证据与当前文件内容不一致"
        : "证据与当前文件内容一致";
  return {
    status,
    reason,
    message,
    observedRevision: options.observedRevision ?? null,
    observedEvidenceFingerprint: evidenceStateFingerprint(observed),
    requiresReconfirmation: false,
    verifiedAt: new Date().toISOString(),
    issues,
  };
}
