import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { CompassError } from "./errors.mjs";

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

async function gitState(root) {
  try {
    const [commit, status] = await Promise.all([
      execFileAsync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }),
      execFileAsync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }),
    ]);
    return {
      gitCommit: commit.stdout.trim() || null,
      dirty: Boolean(status.stdout.trim()),
    };
  } catch {
    return { gitCommit: null, dirty: null };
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
  const state = evidence.some((item) => item?.path) ? await gitState(root) : { gitCommit: null, dirty: null };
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
    const snapshot = {
      ...item,
      path: inspected.path,
      gitCommit: state.gitCommit,
      dirty: state.dirty,
    };
    if (inspected.fileHash) snapshot.fileHash = inspected.fileHash;
    else delete snapshot.fileHash;
    result.push(snapshot);
  }
  return result;
}

export async function verifyEvidenceSnapshots(root, evidence = []) {
  const issues = [];
  for (const item of evidence) {
    if (!item?.path) continue;
    const inspected = await inspectPath(root, item.path, false);
    if (inspected.issue) {
      issues.push(inspected.issue);
      continue;
    }
    if (item.fileHash && inspected.fileHash !== item.fileHash) {
      issues.push({ type: "content-changed", path: inspected.path });
    }
  }
  return {
    status: issues.length ? "stale" : "verified",
    verifiedAt: new Date().toISOString(),
    issues,
  };
}
