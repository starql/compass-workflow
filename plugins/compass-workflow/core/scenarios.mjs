import { randomUUID } from "node:crypto";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { SCHEMA_VERSION } from "./constants.mjs";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import { captureEvidenceSnapshots, refreshEvidenceGitMetadata, verifyEvidenceSnapshots } from "./evidence.mjs";
import { CompassError } from "./errors.mjs";
import { projectDir } from "./paths.mjs";
import { matchesRecordQuery } from "./query.mjs";
import { validateRecord } from "./record-schema.mjs";
import { relationDependencyFingerprint } from "./record-fingerprint.mjs";
import { createInitialRevisionSnapshot, ensureBaseSnapshot, allocateNextRevision, withHistoryMetadata, writeRevisionSnapshot } from "./revision-store.mjs";
import { ensureProjectSubdirectory, findModuleIdentity } from "./profile.mjs";

const compact = (value) => String(value || "").normalize("NFKC").trim().replace(/\s+/g, " ");
const id = (prefix) => `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
async function scenariosDirectory(projectId, home) { return ensureProjectSubdirectory(projectId, home, "scenarios"); }
async function scenarioPath(projectId, recordId, home, options = {}) {
  if (typeof recordId !== "string" || !/^[A-Za-z0-9_-]+$/.test(recordId)) throw new CompassError("invalid_input", "场景 ID 无效。");
  const path = join(await scenariosDirectory(projectId, home), `${recordId}.json`);
  const entry = await lstat(path).catch((error) => error.code === "ENOENT" ? null : Promise.reject(error));
  if (entry?.isSymbolicLink() || entry?.isDirectory()) throw new CompassError("invalid_input", "场景记录不是安全的普通文件。", { path });
  if (!entry && options.required) throw new CompassError("record_not_found", "未找到场景。", { recordId });
  return path;
}

async function relations(projectId, home) {
  const dir = join(projectDir(projectId, home), "relations");
  try { return await Promise.all((await readdir(dir)).filter((name) => name.endsWith(".json")).map((name) => readJson(join(dir, name)))); } catch (error) { if (error.code === "ENOENT") return []; throw error; }
}

function aggregateEvidence(steps) {
  const found = new Map();
  for (const step of steps) for (const item of step.evidence || []) found.set(`${item.path}:${item.line || ""}:${item.note || ""}`, item);
  return [...found.values()];
}

function assertStepEvidence(value) {
  if (!Array.isArray(value)) throw new CompassError("invalid_input", "场景步骤 evidence 必须是数组。");
  if (value.some((item) => !item || typeof item !== "object" || Array.isArray(item) || typeof item.path !== "string" || !item.path.trim())) throw new CompassError("invalid_input", "场景步骤 evidence 必须包含非空 path。");
}

function normalizeParticipants(input = [], existing = null) {
  if (!Array.isArray(input) || !input.length) throw new CompassError("invalid_input", "场景必须包含 participants。");
  const keys = new Set();
  const identities = new Set();
  return input.map((item) => {
    if (!item || typeof item !== "object" || !["actor", "module", "external"].includes(item.type) || !compact(item.label)) throw new CompassError("invalid_input", "场景参与者无效。");
    const ref = item.participantId || item.participantKey;
    if (!ref || keys.has(ref)) throw new CompassError("invalid_input", "participantKey 或 participantId 必须唯一。");
    keys.add(ref);
    if (item.type === "module" && !compact(item.moduleId)) throw new CompassError("invalid_input", "模块参与者必须提供 moduleId。");
    const identity = item.type === "module" ? `module:${compact(item.moduleId).toLowerCase()}` : `${item.type}:${compact(item.label).toLowerCase()}`;
    if (identities.has(identity)) throw new CompassError("invalid_input", "场景参与者语义身份重复。");
    identities.add(identity);
    const old = existing?.find((value) => value.participantId === item.participantId);
    if (item.participantId && !old) throw new CompassError("invalid_input", "participantId 不属于当前场景。");
    return { participantId: item.participantId || id("part"), type: item.type, ...(item.type === "module" ? { moduleId: compact(item.moduleId) } : {}), label: compact(item.label), _ref: ref };
  });
}

async function normalizeSteps(root, projectId, home, input = [], participants, existing = null) {
  if (!Array.isArray(input) || !input.length) throw new CompassError("invalid_input", "场景必须包含 steps。");
  const references = new Map(participants.map((item) => [item._ref, item.participantId]));
  const currentRelations = new Map((await relations(projectId, home)).map((item) => [item.id, item]));
  const ids = new Set();
  const output = [];
  for (const item of input) {
    if ((item.relationRevision !== undefined || item.relationFingerprint !== undefined) && !existing?.some((step) => step.stepId === item.stepId)) throw new CompassError("invalid_input", "relation dependency snapshot 只能由 Core 捕获。");
    const stepId = item.stepId || id("step");
    if (ids.has(stepId) || (item.stepId && !existing?.some((value) => value.stepId === item.stepId))) throw new CompassError("invalid_input", "stepId 重复或不属于当前场景。");
    ids.add(stepId);
    const fromParticipantId = references.get(item.fromParticipantKey || item.fromParticipantId || item.fromParticipantRef);
    const toParticipantId = references.get(item.toParticipantKey || item.toParticipantId || item.toParticipantRef);
    if (!fromParticipantId || !toParticipantId || !Number.isInteger(item.position) || item.position < 1 || !["sync", "async", "response"].includes(item.messageType) || !compact(item.label)) throw new CompassError("invalid_input", "场景步骤引用或顺序无效。");
    assertStepEvidence(item.evidence || []);
    const evidence = await captureEvidenceSnapshots(root, item.evidence || []);
    const relation = item.relationId ? currentRelations.get(item.relationId) : null;
    if (item.relationId && (!relation || relation.candidate || relation.lifecycle !== "active")) throw new CompassError("invalid_input", "场景步骤引用的关系不是正式 active 记录。");
    if (!relation && !evidence.length) throw new CompassError("invalid_input", "场景步骤至少需要 relationId 或直接证据。");
    output.push({ stepId, position: item.position, fromParticipantId, toParticipantId, messageType: item.messageType, label: compact(item.label), ...(relation ? { relationId: relation.id, relationRevision: relation.revision, relationFingerprint: relationDependencyFingerprint(relation) } : {}), evidence });
  }
  return output;
}

export async function upsertScenarioRecord(projectId, input, root, home) {
  const existing = input.id ? await readJson(await scenarioPath(projectId, input.id, home)).catch((error) => error.code === "ENOENT" ? null : Promise.reject(error)) : null;
  if (input.expectedRevision !== undefined && input.expectedRevision !== existing?.revision) throw new CompassError("revision_conflict", "场景 revision 已变化。");
  const participants = normalizeParticipants(input.participants, existing?.participants);
  const steps = await normalizeSteps(root, projectId, home, input.steps, participants, existing?.steps);
  for (const item of participants) delete item._ref;
  const formal = !input.candidate && input.lifecycle !== "candidate";
  const revision = existing ? formal ? (await allocateNextRevision(projectId, "scenario", existing, home)).nextRevision : existing.revision + 1 : 1;
  const now = new Date().toISOString();
  let record = validateRecord({ schemaVersion: SCHEMA_VERSION, id: input.id || id("scn"), projectId, kind: "scenario", title: compact(input.title), content: compact(input.content), scope: input.scope || { modules: [], paths: [] }, authority: input.authority || (formal ? "evidence-supported" : "ai-inferred"), lifecycle: input.lifecycle || (formal ? "active" : "candidate"), evidence: aggregateEvidence(steps), participants, steps, provenance: input.provenance || [], verification: input.verification || { status: formal ? "verified" : "unverified", reason: formal ? "EvidenceMatches" : "RequiresReconfirmation", observedRevision: revision, requiresReconfirmation: !formal, issues: [] }, sensitivity: "normal", revision, supersedes: input.supersedes || [], createdAt: existing?.createdAt || now, updatedAt: now, ...(input.candidate ? { candidate: input.candidate } : {}) });
  if (formal && !existing) record = (await createInitialRevisionSnapshot(projectId, "scenario", record, { action: "create-record" }, home)).record;
  else if (formal && existing && !existing.candidate) { await ensureBaseSnapshot(projectId, "scenario", existing, home); record = withHistoryMetadata(record, { complete: existing.history?.complete ?? false, earliestAvailableRevision: existing.history?.earliestAvailableRevision || existing.revision }); await writeRevisionSnapshot(projectId, "scenario", record, existing.revision, { action: "direct-update" }, home); }
  await writeJsonAtomic(await scenarioPath(projectId, record.id, home), record);
  return record;
}

export async function searchScenarioRecords(projectId, query = "", home, options = {}) {
  const dir = await scenariosDirectory(projectId, home);
  const entries = await readdir(dir, { withFileTypes: true });
  if (entries.some((entry) => entry.isSymbolicLink() && /^[A-Za-z0-9_-]+\.json$/.test(entry.name))) throw new CompassError("invalid_input", "场景目录包含不安全的符号链接。", { dir });
  const list = await Promise.all(entries.filter((entry) => entry.isFile() && !entry.isSymbolicLink() && /^[A-Za-z0-9_-]+\.json$/.test(entry.name)).map((entry) => readJson(join(dir, entry.name))));
  return list.filter((item) => (options.includeInactive || ["active", "candidate", "needs-review"].includes(item.lifecycle)) && matchesRecordQuery(item, query, (item.participants || []).map((part) => part.label)));
}

export async function verifyScenarioRecord(projectId, recordId, root, home) {
  const record = await readJson(await scenarioPath(projectId, recordId, home, { required: true }));
  const relationMap = new Map((await relations(projectId, home)).map((item) => [item.id, item]));
  const issues = [];
  if (!(record.participants || []).length || !(record.steps || []).length) issues.push({ type: "empty-scenario" });
  const profile = await readJson(join(projectDir(projectId, home), "profile.json")).catch(() => ({}));
  for (const participant of record.participants || []) if (participant.type === "module" && !findModuleIdentity(profile, participant.moduleId)) issues.push({ participantId: participant.participantId, type: "module-missing" });
  for (const step of record.steps || []) {
    if (step.relationId) { const relation = relationMap.get(step.relationId); if (!relation || relation.candidate || relation.lifecycle !== "active" || relation.revision !== step.relationRevision || relationDependencyFingerprint(relation) !== step.relationFingerprint) issues.push({ stepId: step.stepId, type: "relation-dependency" }); }
    if ((step.evidence || []).length) { const state = await verifyEvidenceSnapshots(root, step.evidence, { observedRevision: record.revision }); if (state.status !== "verified") issues.push({ stepId: step.stepId, type: "direct-evidence", details: state.issues || [] }); else step.evidence = await refreshEvidenceGitMetadata(root, step.evidence); }
  }
  const before = record.lifecycle;
  record.evidence = aggregateEvidence(record.steps || []);
  if (issues.length) { record.lifecycle = "needs-review"; record.verification = { status: "stale", reason: "RequiresReconfirmation", observedRevision: record.revision, requiresReconfirmation: true, issues }; }
  else if (record.lifecycle === "needs-review") record.verification = { status: "stale", reason: "RequiresReconfirmation", observedRevision: record.revision, requiresReconfirmation: true, issues: [] };
  else record.verification = { status: "verified", reason: "EvidenceMatches", observedRevision: record.revision, requiresReconfirmation: false, issues: [] };
  if (before !== record.lifecycle || issues.length) { record.updatedAt = new Date().toISOString(); await writeJsonAtomic(await scenarioPath(projectId, record.id, home), record); }
  return record;
}

export async function verifyScenarioDraft(projectId, record, root, home) {
  const relationMap = new Map((await relations(projectId, home)).map((item) => [item.id, item]));
  const profile = await readJson(join(projectDir(projectId, home), "profile.json")).catch(() => ({}));
  const issues = [];
  if (!(record.participants || []).length || !(record.steps || []).length) issues.push({ type: "empty-scenario" });
  for (const participant of record.participants || []) if (participant.type === "module" && !findModuleIdentity(profile, participant.moduleId)) issues.push({ participantId: participant.participantId, type: "module-missing" });
  for (const step of record.steps || []) {
    if (step.relationId) { const relation = relationMap.get(step.relationId); if (!relation || relation.candidate || relation.lifecycle !== "active" || (step.relationRevision && relation.revision !== step.relationRevision) || (step.relationFingerprint && relationDependencyFingerprint(relation) !== step.relationFingerprint)) issues.push({ stepId: step.stepId, type: "relation-dependency" }); }
    if ((step.evidence || []).length) { const state = await verifyEvidenceSnapshots(root, step.evidence); if (state.status !== "verified") issues.push({ stepId: step.stepId, type: "direct-evidence" }); }
    if (!step.relationId && !(step.evidence || []).length) issues.push({ stepId: step.stepId, type: "missing-evidence" });
  }
  return { status: issues.length ? "stale" : "verified", issues };
}
