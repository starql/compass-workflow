import { createHash } from "node:crypto";
import { readdir, lstat, mkdir, realpath } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { SCHEMA_VERSION } from "./constants.mjs";
import { readJson, writeImmutableJson, writeJsonAtomic } from "./atomic-store.mjs";
import { CompassError } from "./errors.mjs";
import { projectDir } from "./paths.mjs";
import { canonicalJson, ensureProjectSubdirectory } from "./profile.mjs";
import { recordMutationFingerprint } from "./record-fingerprint.mjs";
import { assertFormalRecordKind, currentDirectoryFor } from "./record-kinds.mjs";

const RECORD_KINDS = new Set(["baseline-fact", "relation", "scenario"]);
const CHANGE_ACTIONS = new Set([
  "create-record",
  "legacy-snapshot",
  "direct-update",
  "confirm-candidate",
  "auto-settle-candidate",
  "refresh-evidence",
  "revise-record",
  "retire-record",
]);
const MAX_REVISION = 99_999_999;

function assertRecordKind(recordKind) {
  assertFormalRecordKind(recordKind);
}

function assertRecordId(recordId) {
  if (typeof recordId !== "string" || !/^[A-Za-z0-9_-]+$/.test(recordId)) {
    throw new CompassError("invalid_input", "revision 记录 ID 无效。", { recordId });
  }
}

function assertRevision(revision) {
  if (!Number.isInteger(revision) || revision < 1 || revision > MAX_REVISION) {
    throw new CompassError("invalid_input", "revision 必须是有效正整数。", { revision });
  }
}

function assertWithin(root, target) {
  const path = relative(root, target);
  if (path.startsWith("..") || isAbsolute(path)) {
    throw new CompassError("invalid_input", "revision 路径超出项目存储目录。", { path: target });
  }
}

async function ensureSafeChild(root, name) {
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
    throw new CompassError("invalid_input", "revision 目录包含不安全的符号链接。", { path });
  }
  const canonical = await realpath(path);
  assertWithin(root, canonical);
  return canonical;
}

async function existingSafeChild(root, name) {
  const path = join(root, name);
  const entry = await lstat(path).catch((error) => error.code === "ENOENT" ? null : Promise.reject(error));
  if (!entry) return null;
  if (!entry.isDirectory() || entry.isSymbolicLink()) {
    throw new CompassError("invalid_input", "revision 目录包含不安全的符号链接。", { path });
  }
  const canonical = await realpath(path);
  assertWithin(root, canonical);
  return canonical;
}

function kindDirectoryName(recordKind) {
  assertRecordKind(recordKind);
  return recordKind;
}

function currentDirectoryName(recordKind) {
  assertRecordKind(recordKind);
  return currentDirectoryFor(recordKind);
}

export function revisionFileName(revision) {
  assertRevision(revision);
  return `${String(revision).padStart(8, "0")}.json`;
}

async function revisionsRoot(projectId, home) {
  return ensureProjectSubdirectory(projectId, home, "revisions");
}

async function existingRevisionDirectory(projectId, recordKind, recordId, home) {
  assertRecordKind(recordKind);
  assertRecordId(recordId);
  const projectRoot = await realpath(projectDir(projectId, home))
    .catch((error) => error.code === "ENOENT" ? null : Promise.reject(error));
  if (!projectRoot) return null;
  const root = await existingSafeChild(projectRoot, "revisions");
  if (!root) return null;
  const kindRoot = await existingSafeChild(root, kindDirectoryName(recordKind));
  if (!kindRoot) return null;
  return existingSafeChild(kindRoot, recordId);
}

export async function revisionDirectory(projectId, recordKind, recordId, home) {
  assertRecordKind(recordKind);
  assertRecordId(recordId);
  const kindRoot = await ensureSafeChild(await revisionsRoot(projectId, home), kindDirectoryName(recordKind));
  return ensureSafeChild(kindRoot, recordId);
}

export async function revisionPath(projectId, recordKind, recordId, revision, home) {
  const directory = await revisionDirectory(projectId, recordKind, recordId, home);
  const path = join(directory, revisionFileName(revision));
  assertWithin(directory, path);
  return path;
}

export async function getRecordPath(projectId, recordKind, recordId, home) {
  assertRecordKind(recordKind);
  assertRecordId(recordId);
  const directory = await ensureProjectSubdirectory(projectId, home, currentDirectoryName(recordKind));
  const path = join(directory, `${recordId}.json`);
  assertWithin(directory, path);
  const entry = await lstat(path).catch((error) => error.code === "ENOENT" ? null : Promise.reject(error));
  if (entry && (!entry.isFile() || entry.isSymbolicLink())) {
    throw new CompassError("invalid_input", "current record 不是安全的普通文件。", { path });
  }
  return path;
}

function assertRecordIdentity(record, projectId, recordKind, recordId) {
  if (!record || typeof record !== "object" || Array.isArray(record)
    || record.projectId !== projectId || record.kind !== recordKind || record.id !== recordId) {
    throw new CompassError("store_corrupt", "记录身份与存储路径不一致。", {
      projectId,
      recordKind,
      recordId,
    });
  }
}

export async function readCurrentRecord(projectId, recordKind, recordId, home, options = {}) {
  const path = await getRecordPath(projectId, recordKind, recordId, home);
  const record = await readJson(path, null);
  if (!record) {
    if (options.required === false) return null;
    throw new CompassError("record_not_found", "未找到 current record。", { recordKind, recordId });
  }
  assertRecordIdentity(record, projectId, recordKind, recordId);
  return record;
}

export async function writeCurrentRecord(projectId, recordKind, recordId, record, home, options = {}) {
  assertRecordIdentity(record, projectId, recordKind, recordId);
  const path = await getRecordPath(projectId, recordKind, recordId, home);
  await writeJsonAtomic(path, record, options);
  return { path, record };
}

function assertSnapshotIdentity(snapshot, projectId, recordKind, recordId, revision) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)
    || snapshot.schemaVersion !== SCHEMA_VERSION
    || snapshot.projectId !== projectId
    || snapshot.recordKind !== recordKind
    || snapshot.recordId !== recordId
    || snapshot.revision !== revision) {
    throw new CompassError("store_corrupt", "revision snapshot 身份与路径不一致。", {
      projectId,
      recordKind,
      recordId,
      revision,
    });
  }
  if (snapshot.parentRevision !== null) {
    assertRevision(snapshot.parentRevision);
    if (snapshot.parentRevision >= revision) {
      throw new CompassError("store_corrupt", "revision snapshot 的 parentRevision 无效。", { revision });
    }
  }
  assertRecordIdentity(snapshot.record, projectId, recordKind, recordId);
  if (snapshot.record.revision !== revision) {
    throw new CompassError("store_corrupt", "revision snapshot 中 record.revision 不一致。", { revision });
  }
  if (snapshot.recordFingerprint !== recordMutationFingerprint(snapshot.record)) {
    throw new CompassError("store_corrupt", "revision snapshot 指纹不一致。", { revision });
  }
  const change = snapshot.change;
  if (!change || typeof change !== "object" || Array.isArray(change) || !CHANGE_ACTIONS.has(change.action)) {
    throw new CompassError("store_corrupt", "revision snapshot change 无效。", { revision });
  }
  if (change.candidateId !== undefined && (typeof change.candidateId !== "string" || !/^maint_[a-f0-9]{20}$/.test(change.candidateId))) {
    throw new CompassError("store_corrupt", "revision snapshot candidateId 无效。", { revision });
  }
  if (change.operationFingerprint !== undefined
    && (typeof change.operationFingerprint !== "string" || !/^sha256:[a-f0-9]{64}$/.test(change.operationFingerprint))) {
    throw new CompassError("store_corrupt", "revision snapshot operationFingerprint 无效。", { revision });
  }
  if (typeof snapshot.createdAt !== "string" || !snapshot.createdAt) {
    throw new CompassError("store_corrupt", "revision snapshot createdAt 无效。", { revision });
  }
  return snapshot;
}

function makeSnapshot(projectId, recordKind, record, parentRevision, change = {}) {
  assertRecordKind(recordKind);
  assertRecordId(record?.id);
  assertRevision(record?.revision);
  if (parentRevision !== null) assertRevision(parentRevision);
  if (parentRevision !== null && parentRevision >= record.revision) {
    throw new CompassError("invalid_input", "parentRevision 必须早于当前 revision。", { parentRevision, revision: record.revision });
  }
  const action = change.action || "direct-update";
  if (!CHANGE_ACTIONS.has(action)) throw new CompassError("invalid_input", "revision change.action 无效。", { action });
  if (change.candidateId !== undefined && (typeof change.candidateId !== "string" || !/^maint_[a-f0-9]{20}$/.test(change.candidateId))) {
    throw new CompassError("invalid_input", "revision change.candidateId 无效。");
  }
  if (change.operationFingerprint !== undefined
    && (typeof change.operationFingerprint !== "string" || !/^sha256:[a-f0-9]{64}$/.test(change.operationFingerprint))) {
    throw new CompassError("invalid_input", "revision change.operationFingerprint 无效。");
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    projectId,
    recordKind,
    recordId: record.id,
    revision: record.revision,
    parentRevision,
    recordFingerprint: recordMutationFingerprint(record),
    record: structuredClone(record),
    change: {
      action,
      ...(change.candidateId === undefined ? {} : { candidateId: change.candidateId }),
      ...(change.operationFingerprint === undefined ? {} : { operationFingerprint: change.operationFingerprint }),
      ...(change.source === undefined ? {} : { source: structuredClone(change.source) }),
      ...(change.confirmedAt === undefined ? {} : { confirmedAt: change.confirmedAt }),
    },
    createdAt: change.createdAt || new Date().toISOString(),
  };
}

async function snapshotEntry(path) {
  const entry = await lstat(path).catch((error) => error.code === "ENOENT" ? null : Promise.reject(error));
  if (entry && (!entry.isFile() || entry.isSymbolicLink())) {
    throw new CompassError("invalid_input", "revision snapshot 不是安全的普通文件。", { path });
  }
  return entry;
}

export async function readRevisionSnapshot(projectId, recordKind, recordId, revision, home, options = {}) {
  assertRevision(revision);
  const directory = await existingRevisionDirectory(projectId, recordKind, recordId, home);
  if (!directory) {
    if (options.required === false) return null;
    throw new CompassError("record_not_found", "未找到 revision snapshot。", { recordKind, recordId, revision });
  }
  const path = join(directory, revisionFileName(revision));
  assertWithin(directory, path);
  const entry = await snapshotEntry(path);
  if (!entry) {
    if (options.required === false) return null;
    throw new CompassError("record_not_found", "未找到 revision snapshot。", { recordKind, recordId, revision });
  }
  return assertSnapshotIdentity(await readJson(path), projectId, recordKind, recordId, revision);
}

export async function listRevisionSnapshots(projectId, recordKind, recordId, home) {
  const directory = await existingRevisionDirectory(projectId, recordKind, recordId, home);
  if (!directory) return [];
  const names = await readdir(directory);
  const revisions = names
    .filter((name) => /^\d{8}\.json$/.test(name))
    .map((name) => Number(name.slice(0, 8)))
    .sort((left, right) => left - right);
  return Promise.all(revisions.map((revision) => readRevisionSnapshot(projectId, recordKind, recordId, revision, home)));
}

export async function writeRevisionSnapshot(projectId, recordKind, record, parentRevision, change, home, options = {}) {
  assertRecordIdentity(record, projectId, recordKind, record.id);
  const snapshot = makeSnapshot(projectId, recordKind, record, parentRevision, change);
  const path = await revisionPath(projectId, recordKind, record.id, record.revision, home);
  const result = await writeImmutableJson(path, snapshot, options);
  return { ...result, snapshot };
}

export function historyMetadata(record, options = {}) {
  assertRevision(record?.revision);
  const existing = record.history;
  const complete = options.complete === undefined
    ? existing?.managed === true ? existing.complete === true : false
    : options.complete === true;
  const earliestAvailableRevision = options.earliestAvailableRevision
    ?? (existing?.managed === true ? existing.earliestAvailableRevision : record.revision);
  assertRevision(earliestAvailableRevision);
  return { managed: true, complete, earliestAvailableRevision };
}

export function withHistoryMetadata(record, options = {}) {
  return { ...structuredClone(record), history: historyMetadata(record, options) };
}

export async function ensureBaseSnapshot(projectId, recordKind, currentRecord, home, options = {}) {
  assertRecordIdentity(currentRecord, projectId, recordKind, currentRecord.id);
  assertRevision(currentRecord.revision);
  const existing = await readRevisionSnapshot(
    projectId, recordKind, currentRecord.id, currentRecord.revision, home, { required: false },
  );
  if (existing) return { snapshot: existing, created: false, reused: true };
  if (currentRecord.history?.managed === true) {
    throw new CompassError("store_corrupt", "受管理记录缺少 current revision snapshot。", {
      recordKind,
      recordId: currentRecord.id,
      revision: currentRecord.revision,
    });
  }
  const legacy = currentRecord.history?.managed !== true;
  const result = await writeRevisionSnapshot(
    projectId,
    recordKind,
    currentRecord,
    null,
    { action: options.action || (legacy ? "legacy-snapshot" : "create-record"), ...options.change },
    home,
    options,
  );
  return { snapshot: result.snapshot, created: result.created, reused: result.reused };
}

export async function allocateNextRevision(projectId, recordKind, currentRecord, home) {
  assertRecordIdentity(currentRecord, projectId, recordKind, currentRecord.id);
  assertRevision(currentRecord.revision);
  const snapshots = await listRevisionSnapshots(projectId, recordKind, currentRecord.id, home);
  const occupied = snapshots.map((snapshot) => snapshot.revision);
  const nextRevision = Math.max(currentRecord.revision, ...occupied, 0) + 1;
  assertRevision(nextRevision);
  return { nextRevision, occupiedRevisions: occupied };
}

export async function createNextRevisionSnapshot(projectId, recordKind, currentRecord, nextRecord, change, home, options = {}) {
  assertRecordIdentity(currentRecord, projectId, recordKind, currentRecord.id);
  assertRecordIdentity(nextRecord, projectId, recordKind, currentRecord.id);
  assertRevision(currentRecord.revision);
  const { nextRevision, occupiedRevisions } = await allocateNextRevision(projectId, recordKind, currentRecord, home);
  const record = withHistoryMetadata({ ...structuredClone(nextRecord), revision: nextRevision }, {
    complete: currentRecord.history?.managed === true ? currentRecord.history.complete : false,
    earliestAvailableRevision: currentRecord.history?.managed === true
      ? currentRecord.history.earliestAvailableRevision
      : currentRecord.revision,
  });
  const result = await writeRevisionSnapshot(
    projectId, recordKind, record, currentRecord.revision, change, home, options,
  );
  return { ...result, record, nextRevision, occupiedRevisions };
}

export async function createInitialRevisionSnapshot(projectId, recordKind, record, change, home, options = {}) {
  assertRecordIdentity(record, projectId, recordKind, record.id);
  if (record.revision !== 1) {
    throw new CompassError("invalid_input", "新正式记录必须从 revision 1 开始。", { revision: record.revision });
  }
  const managedRecord = withHistoryMetadata(record, { complete: true });
  const result = await writeRevisionSnapshot(
    projectId,
    recordKind,
    managedRecord,
    null,
    { action: "create-record", ...change },
    home,
    options,
  );
  return { ...result, record: managedRecord };
}

function historySummary(snapshot) {
  return {
    revision: snapshot.revision,
    parentRevision: snapshot.parentRevision,
    action: snapshot.change.action,
    ...(snapshot.change.candidateId === undefined ? {} : { candidateId: snapshot.change.candidateId }),
    title: snapshot.record.title,
    content: snapshot.record.content,
    lifecycle: snapshot.record.lifecycle,
    createdAt: snapshot.createdAt,
  };
}

export async function findOrphanSnapshots(projectId, recordKind, recordId, home, currentRecord = null) {
  const current = currentRecord || await readCurrentRecord(projectId, recordKind, recordId, home);
  const snapshots = await listRevisionSnapshots(projectId, recordKind, recordId, home);
  const byRevision = new Map(snapshots.map((snapshot) => [snapshot.revision, snapshot]));
  const reachable = new Set();
  let revision = current.revision;
  while (revision !== null) {
    if (reachable.has(revision)) throw new CompassError("store_corrupt", "revision parent 链存在循环。", { revision });
    const snapshot = byRevision.get(revision);
    if (!snapshot) break;
    reachable.add(revision);
    revision = snapshot.parentRevision;
  }
  return snapshots.filter((snapshot) => !reachable.has(snapshot.revision));
}

export async function readRecordHistory(projectId, recordKind, recordId, home, options = {}) {
  const limit = options.limit === undefined ? 20 : options.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new CompassError("invalid_input", "history limit 必须在 1 到 50 之间。");
  }
  const current = await readCurrentRecord(projectId, recordKind, recordId, home);
  assertRevision(current.revision);
  const snapshots = await listRevisionSnapshots(projectId, recordKind, recordId, home);
  const byRevision = new Map(snapshots.map((snapshot) => [snapshot.revision, snapshot]));
  const managed = current.history?.managed === true;
  const currentSnapshot = byRevision.get(current.revision);
  if (managed && !currentSnapshot) {
    throw new CompassError("store_corrupt", "受管理记录缺少 current revision snapshot。", {
      recordKind,
      recordId,
      revision: current.revision,
    });
  }
  const warnings = [];
  if (!managed) {
    warnings.push({
      code: "legacy_partial_history",
      message: "旧记录没有完整 revision 历史。",
    });
  }
  const reachable = new Set();
  const revisions = [];
  let revision = current.revision;
  let truncated = false;
  while (revision !== null) {
    if (reachable.has(revision)) throw new CompassError("store_corrupt", "revision parent 链存在循环。", { revision });
    const snapshot = byRevision.get(revision);
    if (!snapshot) {
      if (managed || reachable.size > 0) {
        throw new CompassError("store_corrupt", "revision parent 链缺少 snapshot。", { revision });
      }
      break;
    }
    reachable.add(revision);
    if (revisions.length < limit) {
      revisions.push(historySummary(snapshot));
    } else {
      truncated = true;
    }
    revision = snapshot.parentRevision;
  }
  const orphanCount = snapshots.filter((snapshot) => !reachable.has(snapshot.revision)).length;
  const earliestAvailableRevision = managed
    ? current.history.earliestAvailableRevision
    : (revisions.at(-1)?.revision || current.revision);
  return {
    recordId,
    kind: recordKind,
    currentRevision: current.revision,
    currentFingerprint: recordMutationFingerprint(current),
    earliestAvailableRevision,
    historyComplete: managed ? current.history.complete === true : false,
    revisions,
    truncated,
    orphanCount,
    warnings,
  };
}

export function revisionOperationFingerprint(value) {
  return `sha256:${createHash("sha256").update(canonicalJson(value)).digest("hex")}`;
}
