import {
  CANDIDATE_EVENT_TYPES,
  CANDIDATE_SOURCE_TYPES,
  CANDIDATE_TARGET_KINDS,
  SCHEMA_VERSION,
} from "./constants.mjs";
import { randomUUID } from "node:crypto";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import { verifyEvidenceSnapshots } from "./evidence.mjs";
import { CompassError } from "./errors.mjs";
import { projectDir } from "./paths.mjs";
import { assertSafeContent } from "./privacy.mjs";
import { RELATION_TYPES, validateRecord } from "./record-schema.mjs";
import { reconcileConflicts } from "./memories.mjs";
import { relationDependencyFingerprint } from "./record-fingerprint.mjs";
import { currentDirectoryFor } from "./record-kinds.mjs";
import {
  readRevisionSnapshot,
  withHistoryMetadata,
  writeCurrentRecord,
  writeRevisionSnapshot,
} from "./revision-store.mjs";

const valueFields = [
  "futureUseful",
  "hardToRecompute",
  "specific",
  "scoped",
];
const sourceFields = new Set(["type", "reference"]);
const scopeFields = new Set(["modules", "paths"]);
const proposalFields = new Set([
  "targetKind",
  "eventType",
  "title",
  "content",
  "scope",
  "evidence",
  "source",
  "value",
  "relationType",
  "from",
  "to",
  "participants",
  "steps",
]);
const explicitUserEvents = new Set([
  "user-correction",
  "decision",
  "constraint",
  "rejected-approach",
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalize(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

function canonical(value) {
  return normalize(value).toLowerCase();
}

function uniqueStrings(values) {
  return [...new Set(values.map(normalize).filter(Boolean))];
}

function normalizeScope(scope) {
  if (!isPlainObject(scope) || !Array.isArray(scope.modules) || !Array.isArray(scope.paths)) {
    return null;
  }
  for (const key of Object.keys(scope)) {
    if (!scopeFields.has(key)) throw new CompassError("invalid_input", `候选 scope 包含未知字段：${key}`);
  }
  if ([...scope.modules, ...scope.paths].some((value) => typeof value !== "string")) {
    throw new CompassError("invalid_input", "候选 scope 只能包含字符串数组。");
  }
  return {
    modules: uniqueStrings(scope.modules),
    paths: uniqueStrings(scope.paths),
  };
}

function validateSource(source) {
  if (!isPlainObject(source)) throw new CompassError("invalid_input", "候选来源必须是对象。");
  for (const key of Object.keys(source)) {
    if (!sourceFields.has(key)) throw new CompassError("invalid_input", `候选来源包含未知字段：${key}`);
  }
  if (!CANDIDATE_SOURCE_TYPES.has(source.type)) {
    throw new CompassError("invalid_input", "候选来源类型无效。");
  }
  if (typeof source.reference !== "string" || !source.reference.trim()) {
    throw new CompassError("invalid_input", "候选来源缺少 reference。");
  }
  return {
    type: source.type,
    reference: normalize(source.reference),
  };
}

function validateValue(value) {
  if (!isPlainObject(value)) return false;
  for (const key of Object.keys(value)) {
    if (!valueFields.includes(key)) throw new CompassError("invalid_input", `候选价值门槛包含未知字段：${key}`);
  }
  return valueFields.every((key) => value[key] === true);
}

function endpointIdentity(endpoint, name) {
  if (!isPlainObject(endpoint)) throw new CompassError("invalid_input", `关系端点 ${name} 必须是对象。`);
  const identity = normalize(endpoint.key || endpoint.label);
  if (!identity || !normalize(endpoint.label)) {
    throw new CompassError("invalid_input", `关系端点 ${name} 至少需要 label。`);
  }
  return canonical(identity);
}

function relationTopic(value) {
  if (!RELATION_TYPES.has(value.relationType)) {
    throw new CompassError("invalid_input", "关系候选类型无效。");
  }
  return [
    value.relationType,
    endpointIdentity(value.from, "from"),
    endpointIdentity(value.to, "to"),
  ].join(":");
}

function topicKey(value) {
  if (value.kind === "relation" || value.targetKind === "relation") return relationTopic(value);
  if (value.kind === "scenario" || value.targetKind === "scenario") return scenarioTopic(value);
  return canonical(value.title);
}

function scenarioParticipants(value) {
  const participants = value.participants || [];
  return participants.map((item) => ({ ref: item.participantKey || item.participantId, identity: item.type === "module" ? `module:${canonical(item.moduleId)}` : `${item.type}:${canonical(item.label)}` })).sort((a, b) => a.identity.localeCompare(b.identity));
}
function scenarioTopic(value) {
  return JSON.stringify({ title: canonical(value.title), modules: [...new Set((value.scope?.modules || []).map(canonical))].sort(), participants: scenarioParticipants(value).map((item) => item.identity) });
}
function scenarioEquivalent(value) {
  const participants = new Map(scenarioParticipants(value).map((item) => [item.ref, item.identity]));
  const steps = (value.steps || []).map((item) => ({ position: item.position, from: participants.get(item.fromParticipantKey || item.fromParticipantId) || "", to: participants.get(item.toParticipantKey || item.toParticipantId) || "", messageType: item.messageType, label: canonical(item.label), relationId: item.relationId || "", evidence: (item.evidence || []).map((e) => `${canonical(e.path)}:${e.line || ""}:${canonical(e.note)}`).sort() })).sort((a, b) => a.position - b.position || JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return JSON.stringify({ title: canonical(value.title), content: canonical(value.content), scope: { modules: [...new Set((value.scope?.modules || []).map(canonical))].sort(), paths: [...new Set((value.scope?.paths || []).map(canonical))].sort() }, participants: scenarioParticipants(value).map((item) => item.identity), steps });
}

function mergeScope(records, incoming) {
  return {
    modules: uniqueStrings([
      ...records.flatMap((record) => record.scope?.modules || []),
      ...incoming.modules,
    ]),
    paths: uniqueStrings([
      ...records.flatMap((record) => record.scope?.paths || []),
      ...incoming.paths,
    ]),
  };
}

function evidenceKey(item) {
  return `${normalize(item?.path)}:${item?.line ?? ""}`;
}

function provenanceKey(item) {
  return `${normalize(item?.type)}:${normalize(item?.reference)}`;
}

function mergeObjects(existing, incoming, keyFor) {
  const merged = new Map();
  for (const item of [...existing, ...incoming]) {
    if (!isPlainObject(item)) continue;
    merged.set(keyFor(item), item);
  }
  return [...merged.values()];
}

function candidateMetadata(input, action, source) {
  return {
    targetKind: input.targetKind,
    eventType: input.eventType,
    proposedAction: action,
    value: Object.fromEntries(valueFields.map((key) => [key, true])),
    source,
  };
}

function makeDraft(input, scope, source, action, lifecycle) {
  const draft = {
    kind: input.targetKind,
    title: normalize(input.title),
    content: normalize(input.content),
    scope,
    authority: "ai-inferred",
    lifecycle,
    evidence: input.evidence.map((item) => ({ ...item })),
    provenance: [{ ...source }],
    candidate: candidateMetadata(input, action, source),
  };
  if (input.targetKind === "relation") {
    draft.relationType = input.relationType;
    draft.from = { ...input.from };
    draft.to = { ...input.to };
  }
  if (input.targetKind === "scenario") {
    draft.participants = structuredClone(input.participants || []);
    draft.steps = structuredClone(input.steps || []);
  }
  return draft;
}

function result(action, reasonCode, matchedRecordIds = [], draft = null) {
  return {
    action,
    reasonCode,
    matchedRecordIds,
    draft,
  };
}

function validateProposal(projectId, input) {
  if (typeof projectId !== "string" || !projectId.trim()) {
    throw new CompassError("invalid_input", "候选规划缺少 projectId。");
  }
  if (!isPlainObject(input)) throw new CompassError("invalid_input", "候选提议必须是对象。");
  assertSafeContent(input);
  for (const key of Object.keys(input)) {
    if (!proposalFields.has(key)) throw new CompassError("invalid_input", `候选提议包含未知字段：${key}`);
  }
  if (!CANDIDATE_TARGET_KINDS.has(input.targetKind)) {
    throw new CompassError("invalid_input", "候选目标类型无效。");
  }
  if (!CANDIDATE_EVENT_TYPES.has(input.eventType)) {
    throw new CompassError("invalid_input", "候选事件类型无效。");
  }
  if (!normalize(input.title) || !normalize(input.content)) {
    throw new CompassError("invalid_input", "候选提议需要 title 和 content。");
  }
  if (input.evidence !== undefined && !Array.isArray(input.evidence)) {
    throw new CompassError("invalid_input", "候选 evidence 必须是数组。");
  }
  const evidence = input.evidence || [];
  if (evidence.some((item) => !isPlainObject(item))) {
    throw new CompassError("invalid_input", "候选 evidence 项必须是对象。");
  }
  if (evidence.some((item) => typeof item.path !== "string" || !item.path.trim())) {
    throw new CompassError("invalid_input", "候选 evidence 项缺少 path。");
  }
  const source = validateSource(input.source);
  if (input.targetKind === "relation") relationTopic(input);
  else if (input.targetKind === "scenario") {
    if (input.eventType !== "verified-scenario" || !Array.isArray(input.participants) || !Array.isArray(input.steps) || !input.participants.length || !input.steps.length) throw new CompassError("invalid_input", "场景候选必须提供 verified-scenario、participants 和 steps。");
  }
  else if (input.relationType !== undefined || input.from !== undefined || input.to !== undefined) {
    throw new CompassError("invalid_input", "非关系候选不能包含关系字段。");
  }
  return {
    scope: normalizeScope(input.scope),
    source,
    valuePassed: validateValue(input.value),
    evidence,
  };
}

export function planCandidate(projectId, input, records = []) {
  if (!Array.isArray(records)) throw new CompassError("invalid_input", "候选规划 records 必须是数组。");
  const { scope, source, valuePassed, evidence } = validateProposal(projectId, input);
  if (!valuePassed) return result("noop", "value-gate-not-met");
  if (!scope) return result("noop", "scope-unclear");

  const proposal = { ...input, evidence };
  const proposalTopic = topicKey(proposal);
  const proposalContent = input.targetKind === "scenario" ? scenarioEquivalent(proposal) : canonical(proposal.content);
  const relevant = records
    .filter((record) => (
      record?.projectId === projectId
      && record.kind === input.targetKind
      && !["rejected", "superseded"].includes(record.lifecycle)
    ))
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));
  const sameTopic = relevant.filter((record) => topicKey(record) === proposalTopic);
  const equivalent = sameTopic.filter((record) => input.targetKind === "scenario" ? scenarioEquivalent(record) === proposalContent : canonical(record.content) === proposalContent);
  const active = equivalent.find((record) => record.lifecycle === "active");
  if (active) return result("noop", "already-active", [active.id]);

  const existingCandidate = equivalent.find((record) => (
    record.authority === "ai-inferred"
    && ["candidate", "needs-review"].includes(record.lifecycle)
  ));
  if (existingCandidate) {
    const draft = {
      ...makeDraft(proposal, mergeScope([existingCandidate], scope), source, "merge-candidate", existingCandidate.lifecycle),
      id: existingCandidate.id,
      title: existingCandidate.title,
      content: existingCandidate.content,
      evidence: mergeObjects(
        existingCandidate.evidence || [],
        evidence,
        evidenceKey,
      ),
      provenance: mergeObjects(
        existingCandidate.provenance || [],
        [source],
        provenanceKey,
      ),
      ...(input.targetKind === "scenario" ? {
        participants: structuredClone(existingCandidate.participants || []),
        steps: structuredClone(existingCandidate.steps || []),
      } : {}),
    };
    return result("merge-candidate", "equivalent-candidate", [existingCandidate.id], draft);
  }

  const needsReview = equivalent.find((record) => record.lifecycle === "needs-review");
  if (needsReview) return result("noop", "already-needs-review", [needsReview.id]);
  if (equivalent.length) return result("noop", "already-recorded", [equivalent[0].id]);

  if (sameTopic.length) {
    return result(
      "mark-conflict",
      "topic-conflict",
      sameTopic.map((record) => record.id),
      makeDraft(proposal, scope, source, "mark-conflict", "needs-review"),
    );
  }

  return result(
    "create-candidate",
    "new-knowledge",
    [],
    makeDraft(proposal, scope, source, "create-candidate", "candidate"),
  );
}

function hasVerifiedRecordEvidence(input, record) {
  if (!isPlainObject(record)) return false;
  return record.kind === input.targetKind
    && Array.isArray(record.evidence)
    && record.evidence.some((item) => typeof item?.path === "string" && item.path.trim())
    && record.verification?.status === "verified"
    && record.verification?.requiresReconfirmation === false;
}

export function classifyCandidateSettlement(input, record = null) {
  if (!isPlainObject(input)) {
    throw new CompassError("invalid_input", "自动沉淀分级输入必须是对象。");
  }
  if (
    input.targetKind === "experience"
    && input.source?.type === "user-statement"
    && explicitUserEvents.has(input.eventType)
  ) {
    return { mode: "automatic", reasonCode: "explicit-user-statement" };
  }
  if (
    ["baseline-fact", "relation"].includes(input.targetKind)
    && (
      hasVerifiedRecordEvidence(input, record)
      || (
        record === null
        && Array.isArray(input.evidence)
        && input.evidence.length > 0
        && (
          (input.targetKind === "baseline-fact" && input.eventType === "verified-fact")
          || (input.targetKind === "relation" && input.eventType === "verified-relation")
        )
      )
    )
  ) {
    return { mode: "automatic", reasonCode: "verified-evidence" };
  }
  if (input.targetKind === "scenario" && input.eventType === "verified-scenario") {
    return { mode: "automatic", reasonCode: "verified-evidence" };
  }
  return { mode: "review", reasonCode: "insufficient-trust" };
}

const recordDirectories = {
  experience: "memories",
  "baseline-fact": "baseline",
  relation: "relations",
  scenario: "scenarios",
};

async function readRecords(dir) {
  try {
    const names = await readdir(dir);
    return Promise.all(names.filter((name) => name.endsWith(".json")).map((name) => readJson(join(dir, name))));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

function recordPath(projectId, record, home) {
  return join(projectDir(projectId, home), record.kind === "experience" ? recordDirectories.experience : currentDirectoryFor(record.kind), `${record.id}.json`);
}

async function findRecord(projectId, id, home) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]+$/.test(id)) {
    throw new CompassError("invalid_input", "候选记录 ID 无效。");
  }
  const root = projectDir(projectId, home);
  for (const [kind, directory] of Object.entries(recordDirectories)) {
    const record = (await readRecords(join(root, directory))).find((item) => item.id === id);
    if (record) return { kind, record };
  }
  throw new CompassError("record_not_found", "未找到候选记录。");
}

export async function listCandidateRecords(projectId, home) {
  const root = projectDir(projectId, home);
  const records = (await Promise.all(Object.values(recordDirectories)
    .map((directory) => readRecords(join(root, directory))))).flat();
  return records
    .filter((record) => record.projectId === projectId
      && record.candidate
      && ["candidate", "needs-review"].includes(record.lifecycle))
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));
}

export async function confirmCandidateRecord(projectId, id, root, home, options = {}) {
  let { record } = await findRecord(projectId, id, home);
  if (!record.candidate && record.lifecycle === "active") return record;
  if (!record.candidate || !["candidate", "needs-review"].includes(record.lifecycle)) {
    throw new CompassError("invalid_input", "该记录不是可确认的候选。", { id });
  }
  if (record.lifecycle === "needs-review" || record.candidate.proposedAction === "mark-conflict") {
    throw new CompassError("conflict_detected", "冲突候选必须先人工处理冲突，不能直接确认。", { id });
  }

  const automatic = options.mode === "automatic";
  if (automatic && record.kind === "experience") {
    const source = record.candidate?.source;
    const eventType = record.candidate?.eventType;
    if (source?.type !== "user-statement" || !explicitUserEvents.has(eventType)) {
      throw new CompassError("invalid_input", "该经验不满足自动沉淀的明确用户陈述条件。", { id });
    }
  }

  const now = new Date().toISOString();
  if (record.kind === "experience") {
    record.authority = "user-confirmed";
    record.lifecycle = "active";
  } else if (record.kind === "scenario") {
    const { verifyScenarioRecord } = await import("./scenarios.mjs");
    const verified = await verifyScenarioRecord(projectId, record.id, root, home);
    if (verified.lifecycle === "needs-review" || verified.verification?.status !== "verified") throw new CompassError("invalid_input", "场景候选步骤证据已失效，不能确认。", { id, verification: verified.verification });
    record = verified;
    record.authority = "evidence-supported";
    record.lifecycle = "active";
  } else {
    if (!(record.evidence || []).some((item) => item?.path)) {
      throw new CompassError("invalid_input", "事实和关系候选必须包含有效证据才能确认。", { id });
    }
    const verification = await verifyEvidenceSnapshots(root, record.evidence);
    if (verification.status !== "verified") {
      throw new CompassError("invalid_input", "事实和关系候选的证据已失效，不能确认。", { id, verification });
    }
    const existingSnapshot = await readRevisionSnapshot(
      projectId,
      record.kind,
      record.id,
      record.revision,
      home,
      { required: false },
    );
    if (existingSnapshot) {
      if (!["confirm-candidate", "auto-settle-candidate"].includes(existingSnapshot.change.action) || existingSnapshot.record.candidate) {
        throw new CompassError("store_corrupt", "候选转正 revision 与既有快照冲突。", {
          id,
          revision: record.revision,
        });
      }
      await writeCurrentRecord(projectId, record.kind, record.id, existingSnapshot.record, home);
      return existingSnapshot.record;
    }
    record.authority = "evidence-supported";
    record.lifecycle = "active";
    record.verification = {
      ...verification,
      observedRevision: record.revision,
      requiresReconfirmation: false,
      lastTransitionAt: now,
    };
  }
  delete record.candidate;
  record.updatedAt = now;
  if (record.kind !== "experience") {
    record = withHistoryMetadata(record, {
      complete: true,
      earliestAvailableRevision: record.revision,
    });
  }
  validateRecord(record);
  if (record.kind === "experience") {
    await writeJsonAtomic(recordPath(projectId, record, home), record);
  } else {
    await writeRevisionSnapshot(
      projectId,
      record.kind,
      record,
      null,
      {
        action: automatic ? "auto-settle-candidate" : "confirm-candidate",
        source: record.provenance?.at(-1) || null,
        confirmedAt: now,
      },
      home,
    );
    await writeCurrentRecord(projectId, record.kind, record.id, record, home);
  }
  return record;
}

export async function rejectCandidateRecord(projectId, id, home) {
  const { record } = await findRecord(projectId, id, home);
  if (record.lifecycle === "rejected") return record;
  if (!record.candidate || !["candidate", "needs-review"].includes(record.lifecycle)) {
    throw new CompassError("invalid_input", "该记录不是可拒绝的候选。", { id });
  }
  record.lifecycle = "rejected";
  delete record.candidate;
  record.updatedAt = new Date().toISOString();
  validateRecord(record);
  await writeJsonAtomic(recordPath(projectId, record, home), record);
  await reconcileConflicts(projectId, home);
  return record;
}

export async function recordCandidateConflict(projectId, recordIds, home) {
  const ids = [...new Set(recordIds)].sort();
  const dir = join(projectDir(projectId, home), "conflicts");
  const existing = (await readRecords(dir)).find((conflict) => (
    conflict.status === "open"
    && Array.isArray(conflict.recordIds)
    && [...conflict.recordIds].sort().join("\u0000") === ids.join("\u0000")
  ));
  if (existing) return existing;
  const conflict = {
    schemaVersion: SCHEMA_VERSION,
    id: `conf_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
    projectId,
    recordIds: ids,
    createdAt: new Date().toISOString(),
    status: "open",
  };
  await mkdir(dir, { recursive: true });
  await writeJsonAtomic(join(dir, `${conflict.id}.json`), conflict);
  return conflict;
}
