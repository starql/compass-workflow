import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, realpath, rm } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import { SCHEMA_VERSION } from "./constants.mjs";
import { CompassError } from "./errors.mjs";
import { projectDir } from "./paths.mjs";

function compareCodePoint(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort(compareCodePoint).map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function normalizeName(value) {
  return String(value || "").normalize("NFKC").trim().toLowerCase();
}

function deterministicLegacyId(key) {
  return `mod_${createHash("sha256").update(canonicalJson(["legacy-module", key])).digest("hex").slice(0, 16)}`;
}

function nowOrNull(profile) {
  return profile?.updatedAt || profile?.createdAt || null;
}

export function normalizeModuleRegistry(profile) {
  const items = Array.isArray(profile?.modules) ? profile.modules : [];
  const seenIds = new Set();
  const seenNames = new Set();
  const timestamp = nowOrNull(profile);
  const modules = [];
  for (const item of items) {
    const raw = typeof item === "string" ? { key: item, label: item } : item;
    if (!raw || typeof raw !== "object") continue;
    const key = normalizeName(raw.key || raw.label);
    if (!key) continue;
    const id = typeof raw.id === "string" && raw.id ? raw.id : deterministicLegacyId(key);
    const aliases = [...new Set((Array.isArray(raw.aliases) ? raw.aliases : [])
      .map(normalizeName).filter((value) => value && value !== key))].sort(compareCodePoint);
    if (seenIds.has(id) || [key, ...aliases].some((value) => seenNames.has(value))) {
      throw new CompassError("module_identity_conflict", "模块身份注册表存在冲突。");
    }
    seenIds.add(id);
    seenNames.add(key);
    aliases.forEach((value) => seenNames.add(value));
    modules.push({
      id,
      key,
      label: String(raw.label || raw.key).trim() || key,
      aliases,
      createdAt: raw.createdAt || timestamp,
      updatedAt: raw.updatedAt || timestamp,
    });
  }
  return modules.sort((left, right) => compareCodePoint(left.id, right.id));
}

export function findModuleIdentity(profile, reference) {
  const value = normalizeName(reference);
  return normalizeModuleRegistry(profile).find((item) => item.id === reference || item.key === value || item.aliases.includes(value)) || null;
}

function profileDefaults(project) {
  const now = new Date().toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    projectId: project.projectId,
    displayName: project.displayName,
    summary: "",
    modules: [],
    coverage: { status: "partial", paths: [], unknowns: [] },
    autoLearning: {
      enabled: false,
      mode: "trusted",
      configuredAt: null,
      lastProcessedAt: null,
      lastProcessedCommit: null,
      lastProcessedFingerprint: null,
      lastPromptedAt: null,
      lastPromptedTurnId: null,
    },
    createdAt: now,
    updatedAt: now,
  };
}

function assertWithin(root, target) {
  const path = relative(root, target);
  if (path.startsWith("..") || isAbsolute(path)) {
    throw new CompassError("invalid_input", "项目存储路径超出罗盘目录。");
  }
}

async function ensureSafeDirectory(root, name) {
  const path = join(root, name);
  let entry;
  try {
    entry = await lstat(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    await mkdir(path, { mode: 0o700 }).catch((mkdirError) => {
      if (mkdirError.code !== "EEXIST") throw mkdirError;
    });
    entry = await lstat(path);
  }
  if (!entry.isDirectory() || entry.isSymbolicLink()) {
    throw new CompassError("invalid_input", "项目存储目录包含不安全的符号链接。", { path });
  }
  const canonical = await realpath(path);
  assertWithin(root, canonical);
  return canonical;
}

export async function canonicalProjectRoot(projectId, home) {
  projectDir(projectId, home);
  await mkdir(home, { recursive: true, mode: 0o700 });
  const canonicalHome = await realpath(home);
  const projectsRoot = await ensureSafeDirectory(canonicalHome, "projects");
  return ensureSafeDirectory(projectsRoot, projectId);
}

export async function ensureProjectSubdirectory(projectId, home, name) {
  if (typeof name !== "string" || !/^[a-z][a-z0-9-]*$/.test(name)) {
    throw new CompassError("invalid_input", "项目存储子目录名称无效。");
  }
  return ensureSafeDirectory(await canonicalProjectRoot(projectId, home), name);
}

async function acquireStateLock(projectId, home) {
  const root = await canonicalProjectRoot(projectId, home);
  const path = join(root, ".state.lock");
  try {
    const handle = await open(path, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
    await handle.sync();
    return { path, handle };
  } catch (error) {
    if (error.code === "EEXIST") throw new CompassError("store_busy", "罗盘项目状态正在被另一个进程更新。", { projectId });
    throw error;
  }
}

export async function withProjectStateLock(projectId, home, action) {
  const lock = await acquireStateLock(projectId, home);
  try {
    return await action();
  } finally {
    await lock.handle.close().catch(() => {});
    await rm(lock.path, { force: true }).catch(() => {});
  }
}

export const withProjectState = withProjectStateLock;

export async function ensureProfileWithinState(project, home) {
  const path = join(await canonicalProjectRoot(project.projectId, home), "profile.json");
  const existing = await readJson(path, null);
  if (existing) return existing;
  const profile = profileDefaults(project);
  await writeJsonAtomic(path, profile);
  return profile;
}

export async function ensureProfile(project, home) {
  const path = join(await canonicalProjectRoot(project.projectId, home), "profile.json");
  try {
    return await readJson(path);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  return withProjectStateLock(project.projectId, home, () => ensureProfileWithinState(project, home));
}

export async function mutateProfileWithinState(project, home, mutate) {
  const path = join(await canonicalProjectRoot(project.projectId, home), "profile.json");
  const profile = await ensureProfileWithinState(project, home);
  const before = canonicalJson(profile);
  const result = await mutate(profile);
  if (canonicalJson(profile) !== before) {
    profile.updatedAt = new Date().toISOString();
    await writeJsonAtomic(path, profile);
  }
  return { profile, result };
}

export function withProfileTransaction(project, home, mutate) {
  return withProjectStateLock(
    project.projectId,
    home,
    () => mutateProfileWithinState(project, home, mutate),
  );
}

export function ensureModuleIdentity(profile, input = {}) {
  const modules = normalizeModuleRegistry(profile);
  const requestedId = input.moduleId || input.id;
  const key = normalizeName(input.key || input.module || input.label);
  if (!key && !requestedId) throw new CompassError("invalid_input", "模块身份需要 key 或 moduleId。");
  const current = requestedId
    ? modules.find((item) => item.id === requestedId)
    : modules.find((item) => item.key === key || item.aliases.includes(key));
  if (requestedId && !current) throw new CompassError("record_not_found", "未找到模块身份。", { moduleId: requestedId });
  const nameOwner = key && modules.find((item) => item.key === key || item.aliases.includes(key));
  if (nameOwner && current && nameOwner.id !== current.id) {
    throw new CompassError("module_identity_conflict", "模块 key 已属于另一个模块。", { key });
  }
  if (nameOwner && !current) return { module: nameOwner, created: false, changed: false };
  const now = new Date().toISOString();
  if (!current) {
    const module = {
      id: `mod_${randomUUID().replaceAll("-", "").slice(0, 16)}`,
      key,
      label: String(input.label || input.key || input.module).trim() || key,
      aliases: [...new Set((input.aliases || []).map(normalizeName).filter((value) => value && value !== key))].sort(compareCodePoint),
      createdAt: now,
      updatedAt: now,
    };
    if (module.aliases.some((alias) => modules.some((item) => item.key === alias || item.aliases.includes(alias)))) {
      throw new CompassError("module_identity_conflict", "模块别名已属于另一个模块。");
    }
    profile.modules = [...modules, module].sort((left, right) => compareCodePoint(left.id, right.id));
    return { module, created: true, changed: true };
  }
  if (!key) return { module: current, created: false, changed: false };
  const aliases = new Set([...current.aliases, ...(input.aliases || []).map(normalizeName).filter(Boolean)]);
  if (current.key !== key) aliases.add(current.key);
  aliases.delete(key);
  const aliasOwner = [...aliases].find((alias) => modules.some((item) => item.id !== current.id
    && (item.key === alias || item.aliases.includes(alias))));
  if (aliasOwner) {
    throw new CompassError("module_identity_conflict", "模块别名已属于另一个模块。", { alias: aliasOwner });
  }
  const next = {
    ...current,
    key,
    label: input.label === undefined ? current.label : String(input.label).trim() || key,
    aliases: [...aliases].sort(compareCodePoint),
    updatedAt: now,
  };
  profile.modules = modules.map((item) => item.id === current.id ? next : item);
  return { module: next, created: false, changed: canonicalJson(current) !== canonicalJson(next) };
}

export async function registerRecordModulesWithinState(project, home, record) {
  const references = [
    ...(record?.scope?.modules || []),
    record?.from?.module,
    record?.to?.module,
    ...(record?.participants || []).filter((item) => item.type === "module").map((item) => item.moduleId),
  ].filter(Boolean);
  if (!references.length) return [];
  const transaction = await mutateProfileWithinState(project, home, (profile) => references
    .map((key) => /^mod_[a-f0-9]{16}$/.test(key) ? ensureModuleIdentity(profile, { moduleId: key }).module : ensureModuleIdentity(profile, { key }).module));
  return transaction.result;
}

export function registerRecordModules(project, home, record) {
  return withProjectStateLock(
    project.projectId,
    home,
    () => registerRecordModulesWithinState(project, home, record),
  );
}
