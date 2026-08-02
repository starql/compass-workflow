import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { readJson } from "./atomic-store.mjs";
import { projectDir } from "./paths.mjs";

const RECORD_DIRECTORIES = [
  { directory: "baseline", recordKind: "baseline-fact" },
  { directory: "relations", recordKind: "relation" },
  { directory: "scenarios", recordKind: "scenario" },
];

function issue(code, severity, details = {}) {
  return { code, severity, ...details };
}

async function safeDirectory(path) {
  const entry = await lstat(path).catch((error) => error.code === "ENOENT" ? null : Promise.reject(error));
  return entry?.isDirectory() && !entry.isSymbolicLink();
}

async function safeJsonFiles(directory) {
  if (!await safeDirectory(directory)) return [];
  const entries = await readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && !entry.isSymbolicLink() && /^\d{8}\.json$|^[A-Za-z0-9_-]+\.json$/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

function isPositiveInteger(value) {
  return Number.isInteger(value) && value >= 1;
}

function hasRecordIdentity(record, projectId, recordKind, recordId) {
  return Boolean(record) && typeof record === "object" && !Array.isArray(record)
    && record.projectId === projectId
    && record.kind === recordKind
    && record.id === recordId
    && isPositiveInteger(record.revision);
}

function snapshotIdentityError(snapshot, projectId, recordKind, recordId, revision) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return "snapshot_not_object";
  if (snapshot.projectId !== projectId) return "project_id";
  if (snapshot.recordKind !== recordKind) return "record_kind";
  if (snapshot.recordId !== recordId) return "record_id";
  if (snapshot.revision !== revision) return "revision";
  if (!hasRecordIdentity(snapshot.record, projectId, recordKind, recordId)) return "record_identity";
  if (snapshot.record.revision !== revision) return "record_revision";
  if (snapshot.parentRevision !== null
    && (!isPositiveInteger(snapshot.parentRevision) || snapshot.parentRevision >= revision)) return "parent_revision";
  return null;
}

async function auditRecord(projectId, recordKind, recordId, current, home) {
  const issues = [];
  if (!hasRecordIdentity(current, projectId, recordKind, recordId)) {
    return [issue("revision-identity-mismatch", "error", {
      recordKind,
      recordId,
      location: "current",
    })];
  }

  const snapshotsDirectory = join(projectDir(projectId, home), "revisions", recordKind, recordId);
  const snapshots = new Map();
  for (const name of await safeJsonFiles(snapshotsDirectory)) {
    if (!/^\d{8}\.json$/.test(name)) continue;
    const revision = Number(name.slice(0, 8));
    let snapshot;
    try {
      snapshot = await readJson(join(snapshotsDirectory, name));
    } catch {
      issues.push(issue("revision-identity-mismatch", "error", {
        recordKind,
        recordId,
        revision,
        location: "snapshot",
        reason: "unreadable",
      }));
      continue;
    }
    const reason = snapshotIdentityError(snapshot, projectId, recordKind, recordId, revision);
    if (reason) {
      issues.push(issue("revision-identity-mismatch", "error", {
        recordKind,
        recordId,
        revision,
        location: "snapshot",
        reason,
      }));
      continue;
    }
    snapshots.set(revision, snapshot);
  }

  const managed = current.history?.managed === true;
  if (!managed) {
    issues.push(issue("legacy_partial_history", "warning", {
      recordKind,
      recordId,
      revision: current.revision,
    }));
  }

  const reachable = new Set();
  let revision = current.revision;
  const currentSnapshot = snapshots.get(revision);
  if (managed && !currentSnapshot) {
    issues.push(issue("missing-current-snapshot", "error", {
      recordKind,
      recordId,
      revision,
    }));
  }

  while (snapshots.has(revision)) {
    if (reachable.has(revision)) {
      issues.push(issue("revision-parent-missing", "error", {
        recordKind,
        recordId,
        revision,
        parentRevision: revision,
        reason: "cycle",
      }));
      break;
    }
    reachable.add(revision);
    const parentRevision = snapshots.get(revision).parentRevision;
    if (parentRevision === null) break;
    if (!snapshots.has(parentRevision)) {
      issues.push(issue("revision-parent-missing", "error", {
        recordKind,
        recordId,
        revision,
        parentRevision,
      }));
      break;
    }
    revision = parentRevision;
  }

  for (const orphanRevision of [...snapshots.keys()].filter((item) => !reachable.has(item)).sort((left, right) => left - right)) {
    issues.push(issue("orphan-revision", "warning", {
      recordKind,
      recordId,
      revision: orphanRevision,
    }));
  }
  return issues;
}

/**
 * 只读审计正式记录的 revision 历史。它不会创建目录、快照或修复损坏数据。
 */
export async function auditRevisionHistory(projectId, home) {
  const root = projectDir(projectId, home);
  if (!await safeDirectory(root)) return [];
  const issues = [];
  for (const { directory, recordKind } of RECORD_DIRECTORIES) {
    const currentDirectory = join(root, directory);
    for (const name of await safeJsonFiles(currentDirectory)) {
      if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue;
      const recordId = name.slice(0, -5);
      let current;
      try {
        current = await readJson(join(currentDirectory, name));
      } catch {
        issues.push(issue("revision-identity-mismatch", "error", {
          recordKind,
          recordId,
          location: "current",
          reason: "unreadable",
        }));
        continue;
      }
      issues.push(...await auditRecord(projectId, recordKind, recordId, current, home));
    }
  }
  return issues;
}
