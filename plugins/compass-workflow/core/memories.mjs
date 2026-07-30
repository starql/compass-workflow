import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { SCHEMA_VERSION } from "./constants.mjs";
import { CompassError } from "./errors.mjs";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import { projectDir } from "./paths.mjs";
import { assertSafeContent } from "./privacy.mjs";
import { validateRecord } from "./record-schema.mjs";

function normalize(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function contentKey(input) {
  return createHash("sha256").update(JSON.stringify([
    input.kind, input.projectId, normalize(input.title), normalize(input.content), input.scope || { modules: [], paths: [] },
  ])).digest("hex");
}

async function listRecords(dir) {
  try {
    const names = await readdir(dir);
    return Promise.all(names.filter((name) => name.endsWith(".json")).map((name) => readJson(join(dir, name))));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

function makeRecord(projectId, input, confirmed) {
  const now = new Date().toISOString();
  return validateRecord({
    schemaVersion: SCHEMA_VERSION,
    id: `mem_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
    projectId,
    kind: "experience",
    title: input.title,
    content: input.content,
    scope: input.scope || { modules: [], paths: [] },
    authority: confirmed ? "user-confirmed" : "ai-inferred",
    lifecycle: confirmed ? "active" : "candidate",
    evidence: [],
    provenance: [{ type: confirmed ? "user-statement" : "ai-observation", reference: input.reference || "current-task", capturedAt: now }],
    verification: { status: "not-applicable", verifiedAt: null, gitCommit: null, dirty: null },
    sensitivity: "normal",
    revision: 1,
    supersedes: [],
    createdAt: now,
    updatedAt: now,
  });
}

async function saveMemory(projectId, input, home, confirmed) {
  if (!input?.title || !input?.content) throw new CompassError("invalid_input", "记忆需要 title 和 content。");
  assertSafeContent(input);
  const dir = join(projectDir(projectId, home), "memories");
  await mkdir(dir, { recursive: true });
  const records = await listRecords(dir);
  const candidate = makeRecord(projectId, input, confirmed);
  const exact = records.find((item) => contentKey(item) === contentKey(candidate));
  if (exact) {
    exact.provenance.push(...candidate.provenance);
    exact.updatedAt = new Date().toISOString();
    if (confirmed) {
      exact.authority = "user-confirmed";
      exact.lifecycle = "active";
    }
    await writeJsonAtomic(join(dir, `${exact.id}.json`), exact);
    return exact;
  }
  const related = records.find((item) => normalize(item.title) === normalize(candidate.title) && !["rejected", "superseded"].includes(item.lifecycle));
  if (related && normalize(related.content) !== normalize(candidate.content)) {
    related.lifecycle = "needs-review";
    candidate.lifecycle = "needs-review";
    const conflict = {
      schemaVersion: SCHEMA_VERSION,
      id: `conf_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
      projectId,
      recordIds: [related.id, candidate.id],
      createdAt: new Date().toISOString(),
      status: "open",
    };
    await writeJsonAtomic(join(dir, `${related.id}.json`), related);
    await writeJsonAtomic(join(projectDir(projectId, home), "conflicts", `${conflict.id}.json`), conflict);
  }
  await writeJsonAtomic(join(dir, `${candidate.id}.json`), candidate);
  return candidate;
}

export function proposeMemory(projectId, input, home) {
  return saveMemory(projectId, input, home, false);
}

export function confirmMemory(projectId, input, home) {
  return saveMemory(projectId, input, home, true);
}

export async function searchMemories(projectId, query = "", home, options = {}) {
  const records = await listRecords(join(projectDir(projectId, home), "memories"));
  const needle = normalize(query);
  return records.filter((item) => (options.includeInactive || ["active", "candidate", "needs-review"].includes(item.lifecycle))
    && (!needle || normalize(`${item.title} ${item.content} ${(item.scope?.modules || []).join(" ")} ${(item.scope?.paths || []).join(" ")}`).includes(needle)));
}

export async function reviseMemory(projectId, id, input, home) {
  const dir = join(projectDir(projectId, home), "memories");
  const old = await readJson(join(dir, `${id}.json`)).catch((error) => {
    if (error.code === "ENOENT") throw new CompassError("record_not_found", "未找到记忆记录。");
    throw error;
  });
  assertSafeContent(input);
  const next = makeRecord(projectId, { ...old, ...input }, true);
  next.revision = old.revision + 1;
  next.supersedes = [old.id, ...(old.supersedes || [])];
  old.lifecycle = "superseded";
  old.updatedAt = new Date().toISOString();
  await writeJsonAtomic(join(dir, `${old.id}.json`), old);
  await writeJsonAtomic(join(dir, `${next.id}.json`), next);
  return next;
}

export async function forgetMemory(projectId, id, home) {
  const path = join(projectDir(projectId, home), "memories", `${id}.json`);
  const record = await readJson(path).catch((error) => {
    if (error.code === "ENOENT") throw new CompassError("record_not_found", "未找到记忆记录。");
    throw error;
  });
  record.lifecycle = "rejected";
  record.updatedAt = new Date().toISOString();
  await writeJsonAtomic(path, record);
  return record;
}

export function listConflicts(projectId, home) {
  return listRecords(join(projectDir(projectId, home), "conflicts"));
}
