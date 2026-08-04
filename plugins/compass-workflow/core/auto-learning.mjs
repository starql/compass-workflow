import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { CompassError } from "./errors.mjs";

const execFileAsync = promisify(execFile);
export const AUTO_LEARNING_MODES = new Set(["trusted"]);

function compareCodePoint(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

async function git(cwd, args, options = {}) {
  try {
    return (await execFileAsync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: options.maxBuffer || 4 * 1024 * 1024,
    })).stdout;
  } catch {
    return null;
  }
}

function hashText(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

async function hashFile(root, relativePath) {
  const target = resolve(root, relativePath);
  const rel = relative(root, target);
  if (!rel || rel.startsWith(`..${sep}`) || rel === ".." || isAbsolute(rel)) return null;
  try {
    const [canonicalRoot, canonicalTarget, entry] = await Promise.all([
      realpath(root),
      realpath(target),
      lstat(target),
    ]);
    const canonicalRel = relative(canonicalRoot, canonicalTarget);
    if (canonicalRel.startsWith(`..${sep}`) || canonicalRel === ".." || isAbsolute(canonicalRel)) return null;
    if (!entry.isFile() || entry.isSymbolicLink()) return null;
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(canonicalTarget)) hash.update(chunk);
    return `sha256:${hash.digest("hex")}`;
  } catch {
    return null;
  }
}

function parseStatus(raw) {
  const tokens = String(raw || "").split("\0").filter(Boolean);
  const paths = [];
  const untracked = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const entry = tokens[index];
    if (entry.length < 4) continue;
    const status = entry.slice(0, 2);
    const path = entry.slice(3);
    if (path) paths.push(path);
    if (status === "??" && path) untracked.push(path);
    if (/[RC]/.test(status) && tokens[index + 1]) paths.push(tokens[++index]);
  }
  return {
    paths: [...new Set(paths)].sort(compareCodePoint),
    untracked: [...new Set(untracked)].sort(compareCodePoint),
  };
}

async function hashUntracked(root, paths) {
  const items = [];
  for (const path of paths) items.push([path, await hashFile(root, path)]);
  return items;
}

export function normalizeAutoLearning(profile) {
  const current = profile?.autoLearning || {};
  return {
    enabled: current.enabled === true,
    mode: AUTO_LEARNING_MODES.has(current.mode) ? current.mode : "trusted",
    configuredAt: current.configuredAt || null,
    lastProcessedAt: current.lastProcessedAt || null,
    lastProcessedCommit: current.lastProcessedCommit || null,
    lastProcessedFingerprint: current.lastProcessedFingerprint || null,
    lastPromptedAt: current.lastPromptedAt || null,
    lastPromptedTurnId: current.lastPromptedTurnId || null,
  };
}

export async function inspectAutoLearningSnapshot(cwd, sinceCommit = null) {
  const root = (await git(cwd, ["rev-parse", "--show-toplevel"]))?.trim();
  if (!root) return { supported: false, reason: "not-git-project", fingerprint: null, head: null, changedPaths: [] };
  const [headText, statusRaw, diffRaw] = await Promise.all([
    git(root, ["rev-parse", "HEAD"]),
    git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]),
    git(root, ["diff", "--binary", "--no-ext-diff", "--no-color", "HEAD", "--"]),
  ]);
  if (headText === null || statusRaw === null || diffRaw === null) {
    return { supported: false, reason: "git-snapshot-failed", fingerprint: null, head: null, changedPaths: [] };
  }
  const head = headText.trim();
  const status = parseStatus(statusRaw);
  const committedPaths = sinceCommit && sinceCommit !== head && /^[a-f0-9]{40,64}$/i.test(sinceCommit)
    ? String(await git(root, ["diff", "--name-only", "-z", `${sinceCommit}..${head}`, "--"]) || "").split("\0").filter(Boolean)
    : [];
  const untracked = await hashUntracked(root, status.untracked);
  const fingerprint = hashText(JSON.stringify({
    head,
    status: hashText(statusRaw),
    diff: hashText(diffRaw),
    untracked,
  }));
  return {
    supported: true,
    reason: null,
    root,
    head,
    fingerprint,
    changedPaths: [...new Set([...committedPaths, ...status.paths])].sort(compareCodePoint),
  };
}

export function configureAutoLearningProfile(profile, input, snapshot) {
  const current = normalizeAutoLearning(profile);
  if (input.enabled === undefined && input.mode === undefined) return current;
  const enabled = input.enabled === undefined ? current.enabled : input.enabled;
  const mode = input.mode === undefined ? current.mode : input.mode;
  if (!AUTO_LEARNING_MODES.has(mode)) throw new CompassError("invalid_input", "自动学习模式无效。");
  if (enabled && !snapshot?.supported) throw new CompassError("invalid_input", "自动增量学习需要 Git 项目。");
  const now = new Date().toISOString();
  profile.autoLearning = {
    ...current,
    enabled,
    mode,
    configuredAt: now,
    ...(enabled && !current.enabled ? {
      lastProcessedAt: now,
      lastProcessedCommit: snapshot.head,
      lastProcessedFingerprint: snapshot.fingerprint,
      lastPromptedAt: null,
      lastPromptedTurnId: null,
    } : {}),
  };
  return normalizeAutoLearning(profile);
}

export function completeAutoLearningProfile(profile, snapshot) {
  const current = normalizeAutoLearning(profile);
  if (!current.enabled) throw new CompassError("invalid_input", "当前项目未开启自动学习。");
  const now = new Date().toISOString();
  profile.autoLearning = {
    ...current,
    lastProcessedAt: now,
    lastProcessedCommit: snapshot.head,
    lastProcessedFingerprint: snapshot.fingerprint,
    lastPromptedAt: null,
    lastPromptedTurnId: null,
  };
  return normalizeAutoLearning(profile);
}

export function markAutoLearningPrompted(profile, turnId) {
  const current = normalizeAutoLearning(profile);
  profile.autoLearning = {
    ...current,
    lastPromptedAt: new Date().toISOString(),
    lastPromptedTurnId: turnId || null,
  };
  return normalizeAutoLearning(profile);
}
