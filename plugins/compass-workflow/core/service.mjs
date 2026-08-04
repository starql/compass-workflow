import { mkdir, readdir, stat, rm } from "node:fs/promises";
import { join } from "node:path";
import { SCHEMA_VERSION } from "./constants.mjs";
import { CompassError, failure, success } from "./errors.mjs";
import { resolveCompassHome, projectDir, registryPath } from "./paths.mjs";
import {
  bindWorkspaceToProject,
  inspectProjectIdentity,
  projectIdForIdentity,
  resolveProject as resolveIdentity,
  resolveWorkspaceBinding,
  validateWorkspaceBinding,
} from "./project-identity.mjs";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import {
  ensureModuleIdentity,
  ensureProfile,
  ensureProfileWithinState,
  findModuleIdentity,
  registerRecordModulesWithinState,
  withProjectStateLock,
  withProfileTransaction,
} from "./profile.mjs";
import { updateCoverage as mergeCoverage } from "./coverage.mjs";
import {
  confirmMemory,
  forgetMemory,
  listConflicts,
  proposeMemory,
  reconcileConflicts,
  reviseMemory,
  saveCandidateMemory,
  searchMemories,
} from "./memories.mjs";
import { reviewBaselineFacts, searchBaseline, upsertBaselineFact, verifyBaselineFact } from "./baseline.mjs";
import {
  classifyCandidateSettlement,
  confirmCandidateRecord,
  listCandidateRecords,
  planCandidate,
  recordCandidateConflict,
  rejectCandidateRecord,
} from "./candidates.mjs";
import { getProjectBrief } from "./recall.mjs";
import { reviewRelationRecords, searchRelationRecords, upsertRelationRecord } from "./relations.mjs";
import { searchScenarioRecords, upsertScenarioRecord, verifyScenarioRecord, verifyScenarioDraft } from "./scenarios.mjs";
import { renderBehaviorView } from "./scenario-renderer.mjs";
import { generateProjectMap } from "./views.mjs";
import { buildCognitiveModel, codePointCompare } from "./cognitive-model.mjs";
import { planProjectDocuments } from "./documents.mjs";
import { persistProjectDocuments } from "./document-store.mjs";
import { readDocumentDependencies } from "./document-store.mjs";
import { buildReviewQueue } from "./review-queue.mjs";
import { recordMutationFingerprint } from "./record-fingerprint.mjs";
import {
  getMaintenanceCandidate,
  listMaintenanceCandidates,
  proposeMaintenanceCandidate,
  rejectMaintenanceCandidate,
  settleMaintenanceCandidate,
} from "./maintenance-candidates.mjs";
import { validateCompassAction } from "./validation.mjs";
import {
  allocateNextRevision,
  ensureBaseSnapshot,
  findOrphanSnapshots,
  listRevisionSnapshots,
  readCurrentRecord,
  readRecordHistory,
  revisionOperationFingerprint,
  withHistoryMetadata,
  writeCurrentRecord,
  writeRevisionSnapshot,
} from "./revision-store.mjs";
import { refreshEvidenceGitMetadata, verifyEvidenceSnapshots } from "./evidence.mjs";
import { validateRecord } from "./record-schema.mjs";
import { auditRevisionHistory } from "./revision-doctor.mjs";
import { moduleDisplayLabel } from "./presentation.mjs";
import {
  completeAutoLearningProfile,
  configureAutoLearningProfile,
  inspectAutoLearningSnapshot,
  markAutoLearningPrompted,
  normalizeAutoLearning,
} from "./auto-learning.mjs";

async function withProjectMutation(project, home, action) {
  return withProjectStateLock(project.projectId, home, async () => {
    await ensureProfileWithinState(project, home);
    return action();
  });
}

function recordModuleReferences(record) {
  return [
    ...(record?.scope?.modules || []),
    record?.from?.module,
    record?.to?.module,
    ...(record?.participants || []).filter((item) => item.type === "module").map((item) => item.moduleId),
  ].filter(Boolean);
}

function preflightRecordModules(profile, record) {
  const clone = structuredClone(profile);
  for (const key of recordModuleReferences(record)) ensureModuleIdentity(clone, /^mod_[a-f0-9]{16}$/.test(key) ? { moduleId: key } : { key });
}

function maintenanceOperationFingerprint(candidate, parentRevision, allocatedRevision) {
  return revisionOperationFingerprint({
    operationKind: candidate.action,
    targetKind: candidate.targetKind,
    targetRecordId: candidate.targetRecordId,
    baseRevision: candidate.baseRevision,
    baseFingerprint: candidate.baseFingerprint,
    proposedFingerprint: candidate.proposedFingerprint,
    parentRevision,
    allocatedRevision,
    candidateId: candidate.id,
  });
}

function findAppliedSnapshot(current, snapshots, candidateId) {
  const byRevision = new Map(snapshots.map((snapshot) => [snapshot.revision, snapshot]));
  const visited = new Set();
  let revision = current.revision;
  while (revision !== null) {
    if (visited.has(revision)) throw new CompassError("store_corrupt", "revision parent 链存在循环。");
    visited.add(revision);
    const snapshot = byRevision.get(revision);
    if (!snapshot) break;
    if (snapshot.change.candidateId === candidateId) return snapshot;
    revision = snapshot.parentRevision;
  }
  return null;
}

function ensureCandidateSnapshot(candidate, snapshot) {
  const expected = maintenanceOperationFingerprint(
    candidate,
    snapshot.parentRevision,
    snapshot.revision,
  );
  if (snapshot.change.operationFingerprint !== expected) {
    throw new CompassError("store_corrupt", "维护候选 revision 的 operationFingerprint 不匹配。", {
      candidateId: candidate.id,
      revision: snapshot.revision,
    });
  }
}

async function findCurrentRecord(projectId, targetKind, recordId, home) {
  const records = targetKind === "baseline-fact"
    ? await searchBaseline(projectId, "", home, { includeInactive: true })
    : targetKind === "relation"
      ? await searchRelationRecords(projectId, "", home, { includeInactive: true })
      : await searchScenarioRecords(projectId, "", home, { includeInactive: true });
  const record = records.find((item) => item.id === recordId);
  if (!record) throw new CompassError("record_not_found", "未找到维护目标记录。", { targetKind, recordId });
  return record;
}

export class CompassService {
  constructor(options = {}) {
    this.home = options.home || resolveCompassHome(options.env);
    this.faultInjection = options.faultInjection || {};
  }

  async run(action, input = {}) {
    try {
      const data = await this[action](validateCompassAction(action, input));
      const truncated = Boolean(data?.truncated);
      if (Array.isArray(data?.warnings)) {
        const { warnings, ...payload } = data;
        return success(payload, warnings, { truncated });
      }
      return success(data, [], { truncated });
    } catch (error) {
      return failure(error);
    }
  }

  async resolveProject(input) {
    if (!input.cwd) throw new CompassError("invalid_input", "缺少 cwd。");
    return resolveIdentity(input.cwd, this.home);
  }

  async project(input) {
    return this.resolveProject(input);
  }

  async autoLearningProject(cwd) {
    const identity = await inspectProjectIdentity(cwd);
    if (identity.kind === "path") {
      const bound = await resolveWorkspaceBinding(identity.root, this.home);
      if (bound) return bound;
    }
    return resolveIdentity(identity.root, this.home);
  }

  async brief(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    const brief = await getProjectBrief(project.projectId, input.query || "", this.home, project);
    const [baseline, relations, candidates] = await Promise.all([
      searchBaseline(project.projectId, "", this.home, { includeInactive: true }),
      searchRelationRecords(project.projectId, "", this.home, { includeInactive: true }),
      listMaintenanceCandidates(project.projectId, { status: "candidate", limit: 50 }, this.home),
    ]);
    const records = [...baseline, ...relations].filter((record) => record.lifecycle === "needs-review" && !record.candidate);
    if (!records.length) return { ...brief, reviewHints: [] };
    const sourceKeys = records.map((record) => `record:${record.id}`);
    const dependencyResult = await readDocumentDependencies(project.projectId, sourceKeys, this.home);
    const queue = buildReviewQueue({
      records,
      query: input.query || "",
      dependencies: dependencyResult.dependencies,
      candidates: candidates.items,
      limit: 3,
      warnings: dependencyResult.warnings,
    });
    return {
      ...brief,
      reviewHints: queue.items.map((item) => ({
        recordId: item.recordId,
        kind: item.kind,
        title: item.title,
        revision: item.revision,
        reason: item.verification?.reason || item.verification?.status || "RequiresReconfirmation",
        suggestedCall: {
          tool: "get_review_queue",
          arguments: { cwd: project.root, query: input.query || "" },
        },
      })),
    };
  }

  async remember(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const record = await confirmMemory(project.projectId, input, this.home);
      await registerRecordModulesWithinState(project, this.home, record);
      return record;
    });
  }

  async configureAutoLearning(input) {
    const project = await this.autoLearningProject(input.cwd);
    if (input.workspaceCwd) await validateWorkspaceBinding(input.workspaceCwd, project);
    const snapshot = await inspectAutoLearningSnapshot(project.root);
    const transaction = await withProfileTransaction(project, this.home, (profile) => (
      configureAutoLearningProfile(profile, input, snapshot)
    ));
    const workspaceBinding = input.workspaceCwd && transaction.result.enabled
      ? await bindWorkspaceToProject(input.workspaceCwd, project, this.home)
      : project.workspaceBinding || null;
    return {
      projectId: project.projectId,
      root: project.root,
      workspaceBinding,
      ...transaction.result,
    };
  }

  async autoLearningStatus(input) {
    const project = await this.autoLearningProject(input.cwd);
    const profile = await ensureProfile(project, this.home);
    const config = normalizeAutoLearning(profile);
    const snapshot = config.enabled
      ? await inspectAutoLearningSnapshot(project.root, config.lastProcessedCommit)
      : null;
    return {
      projectId: project.projectId,
      root: project.root,
      resolution: project.resolution || "project-identity",
      workspaceBinding: project.workspaceBinding || null,
      ...config,
      snapshot,
    };
  }

  async peekAutoLearningStatus(input) {
    const identity = await inspectProjectIdentity(input.cwd);
    const directProjectId = projectIdForIdentity(identity);
    const bound = identity.kind === "path"
      ? await resolveWorkspaceBinding(identity.root, this.home)
      : null;
    const projectId = bound?.projectId || directProjectId;
    const root = bound?.root || identity.root;
    const profile = await readJson(join(projectDir(projectId, this.home), "profile.json"), null);
    const config = normalizeAutoLearning(profile);
    const resolution = bound?.resolution || "project-identity";
    const workspaceRoot = bound?.workspaceRoot || null;
    if (!config.enabled) return { projectId, root, resolution, workspaceRoot, ...config, snapshot: null };
    const snapshot = await inspectAutoLearningSnapshot(root, config.lastProcessedCommit);
    return { projectId, root, resolution, workspaceRoot, ...config, snapshot };
  }

  async completeAutoLearningCycle(input) {
    const project = await this.autoLearningProject(input.cwd);
    const profile = await ensureProfile(project, this.home);
    const config = normalizeAutoLearning(profile);
    const snapshot = await inspectAutoLearningSnapshot(project.root, config.lastProcessedCommit);
    if (!snapshot.supported) throw new CompassError("invalid_input", "无法取得自动学习 Git 增量快照。");
    const transaction = await withProfileTransaction(project, this.home, (current) => (
      completeAutoLearningProfile(current, snapshot)
    ));
    return {
      projectId: project.projectId,
      root: project.root,
      processedFingerprint: snapshot.fingerprint,
      processedCommit: snapshot.head,
      changedPaths: snapshot.changedPaths,
      config: transaction.result,
    };
  }

  async prepareAutoLearningStop(input) {
    const peeked = await this.peekAutoLearningStatus({ cwd: input.cwd });
    if (!peeked.enabled || input.stopHookActive === true) {
      return { shouldContinue: false, project: { projectId: peeked.projectId, root: peeked.root }, config: peeked, snapshot: null };
    }
    const project = await this.autoLearningProject(input.cwd);
    const profile = await ensureProfile(project, this.home);
    const config = normalizeAutoLearning(profile);
    const snapshot = await inspectAutoLearningSnapshot(project.root, config.lastProcessedCommit);
    if (!snapshot.supported || snapshot.fingerprint === config.lastProcessedFingerprint) {
      return { shouldContinue: false, project, config, snapshot };
    }
    if (input.turnId && config.lastPromptedTurnId === input.turnId) {
      return { shouldContinue: false, project, config, snapshot };
    }
    const transaction = await withProfileTransaction(project, this.home, (current) => (
      markAutoLearningPrompted(current, input.turnId)
    ));
    return { shouldContinue: true, project, config: transaction.result, snapshot };
  }

  async propose(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const record = await proposeMemory(project.projectId, input, this.home);
      await registerRecordModulesWithinState(project, this.home, record);
      return record;
    });
  }

  async proposeKnowledge(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const { cwd, ...proposal } = input;
      const records = [
        ...await searchMemories(project.projectId, "", this.home, { includeInactive: true }),
        ...await searchBaseline(project.projectId, "", this.home, { includeInactive: true }),
        ...await searchRelationRecords(project.projectId, "", this.home, { includeInactive: true }),
        ...await searchScenarioRecords(project.projectId, "", this.home, { includeInactive: true }),
      ];
      const planned = planCandidate(project.projectId, proposal, records);
      if (planned.action === "noop") {
        return {
          action: planned.action,
          reasonCode: planned.reasonCode,
          matchedRecordIds: planned.matchedRecordIds,
          record: null,
          settlement: {
            mode: "none",
            status: "unchanged",
            reasonCode: planned.reasonCode === "already-active" ? "duplicate" : planned.reasonCode,
          },
        };
      }

      preflightRecordModules(await ensureProfileWithinState(project, this.home), planned.draft);

      let record;
      if (planned.draft.kind === "experience") {
        record = await saveCandidateMemory(project.projectId, planned.draft, this.home);
      } else if (planned.draft.kind === "baseline-fact") {
        record = await upsertBaselineFact(project.projectId, planned.draft, project.root, this.home);
      } else if (planned.draft.kind === "relation") {
        record = await upsertRelationRecord(project.projectId, planned.draft, project.root, this.home);
      } else {
        record = await upsertScenarioRecord(project.projectId, planned.draft, project.root, this.home);
      }
      if (planned.action === "mark-conflict") {
        await recordCandidateConflict(project.projectId, [...planned.matchedRecordIds, record.id], this.home);
      }
      await registerRecordModulesWithinState(project, this.home, record);

      let settlement = planned.action === "mark-conflict"
        ? { mode: "review", status: "review-required", reasonCode: "conflict" }
        : { ...classifyCandidateSettlement(proposal, record), status: "review-required" };
      if (settlement.mode === "automatic") {
        try {
          record = await confirmCandidateRecord(
            project.projectId,
            record.id,
            project.root,
            this.home,
            { mode: "automatic" },
          );
          settlement.status = "active";
        } catch (error) {
          if (!(error instanceof CompassError) || error.code !== "invalid_input") throw error;
          settlement = {
            mode: "review",
            status: "review-required",
            reasonCode: "evidence-verification-failed",
          };
          record = (await listCandidateRecords(project.projectId, this.home))
            .find((item) => item.id === record.id) || record;
        }
      }
      return {
        action: planned.action,
        reasonCode: planned.reasonCode,
        matchedRecordIds: planned.matchedRecordIds,
        record,
        settlement,
      };
    });
  }

  async listCandidates(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return listCandidateRecords(project.projectId, this.home);
  }

  async confirmCandidate(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const record = await confirmCandidateRecord(project.projectId, input.id, project.root, this.home);
      await registerRecordModulesWithinState(project, this.home, record);
      return record;
    });
  }

  async rejectCandidate(input) {
    const project = await this.project(input);
    return withProjectMutation(
      project,
      this.home,
      () => rejectCandidateRecord(project.projectId, input.id, this.home),
    );
  }

  async view(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return {
      baseline: await searchBaseline(project.projectId, input.query || "", this.home),
      relations: await searchRelationRecords(project.projectId, input.query || "", this.home, { module: input.module }),
      scenarios: await searchScenarioRecords(project.projectId, input.query || "", this.home, { module: input.module }),
      memories: await searchMemories(project.projectId, input.query || "", this.home),
      conflicts: await listConflicts(project.projectId, this.home),
    };
  }

  async revise(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const record = await reviseMemory(project.projectId, input.id, input, this.home);
      await registerRecordModulesWithinState(project, this.home, record);
      return record;
    });
  }

  async forget(input) {
    const project = await this.project(input);
    return withProjectMutation(
      project,
      this.home,
      () => forgetMemory(project.projectId, input.id, this.home),
    );
  }

  async upsertBaseline(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const record = await upsertBaselineFact(project.projectId, input, project.root, this.home);
      await registerRecordModulesWithinState(project, this.home, record);
      return record;
    });
  }

  async verifyBaseline(input) {
    const project = await this.project(input);
    return withProjectMutation(
      project,
      this.home,
      () => verifyBaselineFact(project.projectId, input.id, project.root, this.home),
    );
  }

  async upsertRelation(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const record = await upsertRelationRecord(project.projectId, input, project.root, this.home);
      await registerRecordModulesWithinState(project, this.home, record);
      return record;
    });
  }

  async updateCoverage(input) {
    const project = await this.project(input);
    const transaction = await withProfileTransaction(project, this.home, (profile) => {
      const coverage = mergeCoverage(profile, input);
      for (const unknown of coverage.unknowns) {
        for (const key of unknown.modules) ensureModuleIdentity(profile, { key });
      }
      return coverage;
    });
    return transaction.result;
  }

  async upsertProjectModule(input) {
    const project = await this.project(input);
    const transaction = await withProfileTransaction(project, this.home, (profile) => ensureModuleIdentity(profile, input).module);
    return transaction.result;
  }

  async searchRelations(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return searchRelationRecords(project.projectId, input.query || "", this.home, { module: input.module });
  }

  async reviewStale(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, () => this.reviewStaleWithinState(project));
  }

  async reviewStaleWithinState(project) {
    const baseline = await reviewBaselineFacts(project.projectId, project.root, this.home);
    const relations = await reviewRelationRecords(project.projectId, project.root, this.home);
    const scenarios = await Promise.all((await searchScenarioRecords(project.projectId, "", this.home)).map((item) => verifyScenarioRecord(project.projectId, item.id, project.root, this.home)));
    const records = [...baseline, ...relations, ...scenarios];
    const staleRecords = records.filter((item) => item.lifecycle === "needs-review");
    return {
      reviewed: records.length,
      stale: staleRecords.length,
      staleRecordIds: staleRecords.map((item) => item.id),
      baseline: {
        reviewed: baseline.length,
        stale: baseline.filter((item) => item.lifecycle === "needs-review").length,
      },
      relations: {
        reviewed: relations.length,
        stale: relations.filter((item) => item.lifecycle === "needs-review").length,
      },
      scenarios: { reviewed: scenarios.length, stale: scenarios.filter((item) => item.lifecycle === "needs-review").length },
    };
  }

  async getReviewQueue(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      await this.reviewStaleWithinState(project);
      const [baseline, relations, scenarios, candidates] = await Promise.all([
        searchBaseline(project.projectId, "", this.home, { includeInactive: true }),
        searchRelationRecords(project.projectId, "", this.home, { includeInactive: true }),
        searchScenarioRecords(project.projectId, "", this.home, { includeInactive: true }),
        listMaintenanceCandidates(project.projectId, { status: "candidate", limit: 50 }, this.home),
      ]);
      const records = [...baseline, ...relations, ...scenarios];
      const sourceKeys = records
        .filter((record) => record.lifecycle === "needs-review" && !record.candidate)
        .map((record) => `record:${record.id}`);
      const dependencyResult = await readDocumentDependencies(project.projectId, sourceKeys, this.home);
      return buildReviewQueue({
        records,
        query: input.query || "",
        module: input.module,
        dependencies: dependencyResult.dependencies,
        candidates: candidates.items,
        limit: input.limit,
        cursor: input.cursor,
        warnings: dependencyResult.warnings,
      });
    });
  }

  async proposeRecordMaintenance(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const target = await findCurrentRecord(
        project.projectId,
        input.targetKind,
        input.targetRecordId,
        this.home,
      );
      const fingerprint = recordMutationFingerprint(target);
      const profile = await ensureProfileWithinState(project, this.home);
      const { cwd: _cwd, ...proposal } = input;
      const result = await proposeMaintenanceCandidate(
        project.projectId,
        project.root,
        proposal,
        target,
        this.home,
        fingerprint,
        { preflight: (proposedState) => preflightRecordModules(profile, proposedState) },
      );
      return result;
    });
  }

  async listRecordMaintenanceCandidates(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return listMaintenanceCandidates(project.projectId, input, this.home);
  }

  async maintenanceResponse(project, candidate, appliedSnapshot, current, snapshots, options = {}) {
    if (options.replaySideEffects) {
      await registerRecordModulesWithinState(project, this.home, appliedSnapshot.record);
      await reconcileConflicts(project.projectId, this.home);
    }
    const profile = await ensureProfileWithinState(project, this.home);
    const parent = snapshots.find((snapshot) => snapshot.revision === appliedSnapshot.parentRevision);
    const moduleIds = [...new Set([
      ...recordModuleReferences(parent?.record),
      ...recordModuleReferences(appliedSnapshot.record),
    ].map((reference) => findModuleIdentity(profile, reference)?.id).filter(Boolean))].sort();
    const dependencyResult = await readDocumentDependencies(
      project.projectId,
      [`record:${candidate.targetRecordId}`],
      this.home,
    );
    const affectedSectionIds = [...new Set([
      ...(dependencyResult.dependencies[`record:${candidate.targetRecordId}`] || []),
      ...moduleIds.map((id) => `module:${id}`),
      ...(candidate.targetKind === "scenario" ? [`scenario:${candidate.targetRecordId}`] : []),
    ])].sort();
    const confirmedAt = appliedSnapshot.change.confirmedAt || new Date().toISOString();
    const result = {
      recordId: candidate.targetRecordId,
      appliedRevision: appliedSnapshot.revision,
      currentRevision: current.revision,
      recordFingerprint: appliedSnapshot.recordFingerprint,
      affectedModuleIds: moduleIds,
      affectedSectionIds,
      confirmedAt,
    };
    await settleMaintenanceCandidate(project.projectId, candidate.id, result, this.home);
    const history = await readRecordHistory(
      project.projectId,
      candidate.targetKind,
      candidate.targetRecordId,
      this.home,
      { limit: 20 },
    );
    return {
      candidateId: candidate.id,
      action: candidate.action,
      ...result,
      currentHead: current,
      history,
      warnings: [...dependencyResult.warnings, ...(history.warnings || [])],
    };
  }

  async confirmedMaintenanceResponse(project, candidate) {
    const current = await readCurrentRecord(
      project.projectId,
      candidate.targetKind,
      candidate.targetRecordId,
      this.home,
    );
    const history = await readRecordHistory(
      project.projectId,
      candidate.targetKind,
      candidate.targetRecordId,
      this.home,
      { limit: 20 },
    );
    return {
      candidateId: candidate.id,
      action: candidate.action,
      ...candidate.result,
      currentRevision: current.revision,
      currentHead: current,
      history,
      warnings: history.warnings || [],
    };
  }

  async confirmRecordMaintenance(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const candidate = await getMaintenanceCandidate(project.projectId, input.id, this.home);
      if (candidate.status === "confirmed") return this.confirmedMaintenanceResponse(project, candidate);
      if (candidate.status === "rejected") {
        throw new CompassError("invalid_input", "已拒绝的维护候选不能确认。", { id: candidate.id });
      }
      const current = await readCurrentRecord(
        project.projectId,
        candidate.targetKind,
        candidate.targetRecordId,
        this.home,
      );
      const snapshots = await listRevisionSnapshots(
        project.projectId,
        candidate.targetKind,
        candidate.targetRecordId,
        this.home,
      );
      const applied = findAppliedSnapshot(current, snapshots, candidate.id);
      if (applied) {
        ensureCandidateSnapshot(candidate, applied);
        return this.maintenanceResponse(
          project,
          candidate,
          applied,
          current,
          snapshots,
          { replaySideEffects: applied.revision === current.revision },
        );
      }

      const orphans = (await findOrphanSnapshots(
        project.projectId,
        candidate.targetKind,
        candidate.targetRecordId,
        this.home,
        current,
      )).filter((snapshot) => snapshot.change.candidateId === candidate.id);
      if (orphans.length > 1) {
        throw new CompassError("store_corrupt", "同一维护候选存在多个孤立 revision。", {
          candidateId: candidate.id,
        });
      }
      if (orphans.length === 1) {
        const orphan = orphans[0];
        ensureCandidateSnapshot(candidate, orphan);
        if (
          current.revision !== candidate.baseRevision
          || recordMutationFingerprint(current) !== candidate.baseFingerprint
        ) {
          throw new CompassError("revision_conflict", "维护目标已在孤立 snapshot 后发生变化。", {
            targetRecordId: candidate.targetRecordId,
            expectedRevision: candidate.baseRevision,
            actualRevision: current.revision,
            candidateId: candidate.id,
          });
        }
        if (candidate.action !== "retire-record") {
          const verification = candidate.targetKind === "scenario"
            ? await verifyScenarioDraft(project.projectId, orphan.record, project.root, this.home)
            : await verifyEvidenceSnapshots(project.root, orphan.record.evidence, { observedRevision: orphan.revision });
          if (verification.status !== "verified") {
            throw new CompassError("invalid_input", "维护候选证据已变化，不能恢复应用。", {
              candidateId: candidate.id,
              verification,
            });
          }
        }
        validateRecord(orphan.record);
        const profile = await ensureProfileWithinState(project, this.home);
        preflightRecordModules(profile, orphan.record);
        await writeCurrentRecord(
          project.projectId,
          candidate.targetKind,
          candidate.targetRecordId,
          orphan.record,
          this.home,
        );
        await this.faultInjection.afterHead?.();
        await registerRecordModulesWithinState(project, this.home, orphan.record);
        await reconcileConflicts(project.projectId, this.home);
        await this.faultInjection.afterSideEffects?.();
        await this.faultInjection.beforeCandidateSettlement?.();
        return this.maintenanceResponse(project, candidate, orphan, orphan.record, snapshots);
      }

      const actualFingerprint = recordMutationFingerprint(current);
      if (
        current.revision !== candidate.baseRevision
        || actualFingerprint !== candidate.baseFingerprint
      ) {
        throw new CompassError("revision_conflict", "维护候选的基础记录已变化。", {
          targetRecordId: candidate.targetRecordId,
          expectedRevision: candidate.baseRevision,
          actualRevision: current.revision,
          candidateId: candidate.id,
        });
      }

      const profile = await ensureProfileWithinState(project, this.home);
      preflightRecordModules(profile, candidate.proposedState);
      await ensureBaseSnapshot(
        project.projectId,
        candidate.targetKind,
        current,
        this.home,
      );
      const { nextRevision } = await allocateNextRevision(
        project.projectId,
        candidate.targetKind,
        current,
        this.home,
      );
      const now = new Date().toISOString();
      let evidence = structuredClone(candidate.proposedState.evidence || []);
      let verification = structuredClone(current.verification);
      if (candidate.action !== "retire-record") {
        verification = candidate.targetKind === "scenario"
          ? await verifyScenarioDraft(project.projectId, candidate.proposedState, project.root, this.home)
          : await verifyEvidenceSnapshots(project.root, evidence, { observedRevision: nextRevision });
        if (verification.status !== "verified") {
          throw new CompassError("invalid_input", "维护候选证据已变化，不能确认。", {
            candidateId: candidate.id,
            verification,
          });
        }
        evidence = await refreshEvidenceGitMetadata(project.root, evidence);
        if (candidate.targetKind === "scenario") {
          candidate.proposedState.steps = await Promise.all((candidate.proposedState.steps || []).map(async (step) => ({
            ...step,
            evidence: await refreshEvidenceGitMetadata(project.root, step.evidence || []),
          })));
          evidence = candidate.proposedState.steps.flatMap((step) => step.evidence || []);
        }
        verification = {
          ...verification,
          requiresReconfirmation: false,
          lastTransitionAt: now,
        };
      }
      let next = {
        ...structuredClone(candidate.proposedState),
        schemaVersion: SCHEMA_VERSION,
        revision: nextRevision,
        evidence,
        verification,
        updatedAt: now,
      };
      next = withHistoryMetadata(next, {
        complete: current.history?.managed === true ? current.history.complete : false,
        earliestAvailableRevision: current.history?.managed === true
          ? current.history.earliestAvailableRevision
          : current.revision,
      });
      validateRecord(next);
      const operationFingerprint = maintenanceOperationFingerprint(
        candidate,
        current.revision,
        nextRevision,
      );
      await this.faultInjection.beforeSnapshot?.();
      const revisionResult = await writeRevisionSnapshot(
        project.projectId,
        candidate.targetKind,
        next,
        current.revision,
        {
          action: candidate.action,
          candidateId: candidate.id,
          operationFingerprint,
          source: { type: "user-confirmation", reference: candidate.id },
          confirmedAt: now,
          createdAt: now,
        },
        this.home,
      );
      await this.faultInjection.afterSnapshot?.();
      await writeCurrentRecord(
        project.projectId,
        candidate.targetKind,
        candidate.targetRecordId,
        revisionResult.snapshot.record,
        this.home,
      );
      await this.faultInjection.afterHead?.();
      await registerRecordModulesWithinState(project, this.home, revisionResult.snapshot.record);
      await reconcileConflicts(project.projectId, this.home);
      await this.faultInjection.afterSideEffects?.();
      await this.faultInjection.beforeCandidateSettlement?.();
      return this.maintenanceResponse(
        project,
        candidate,
        revisionResult.snapshot,
        revisionResult.snapshot.record,
        [...snapshots, revisionResult.snapshot],
      );
    });
  }

  async rejectRecordMaintenance(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const candidate = await getMaintenanceCandidate(project.projectId, input.id, this.home);
      if (candidate.status === "confirmed") return candidate;
      if (candidate.status === "rejected") return candidate;
      const current = await readCurrentRecord(
        project.projectId,
        candidate.targetKind,
        candidate.targetRecordId,
        this.home,
      );
      const snapshots = await listRevisionSnapshots(
        project.projectId,
        candidate.targetKind,
        candidate.targetRecordId,
        this.home,
      );
      const applied = findAppliedSnapshot(current, snapshots, candidate.id);
      if (applied) {
        ensureCandidateSnapshot(candidate, applied);
        return this.maintenanceResponse(
          project,
          candidate,
          applied,
          current,
          snapshots,
          { replaySideEffects: applied.revision === current.revision },
        );
      }
      return rejectMaintenanceCandidate(project.projectId, input.id, this.home);
    });
  }

  async recordHistory(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return readRecordHistory(
      project.projectId,
      input.targetKind,
      input.recordId,
      this.home,
      { limit: input.limit },
    );
  }

  async projectMap(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const profile = await ensureProfileWithinState(project, this.home);
      const baseline = await reviewBaselineFacts(project.projectId, project.root, this.home);
      const relations = await reviewRelationRecords(project.projectId, project.root, this.home);
      return generateProjectMap(
        project.projectId,
        profile,
        baseline,
        relations,
        input.module,
        this.home,
      );
    });
  }

  async behaviorView(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const record = await findCurrentRecord(project.projectId, "scenario", input.id, this.home);
      if (record.candidate || record.authority === "ai-inferred" || !["active", "needs-review"].includes(record.lifecycle)) throw new CompassError("invalid_input", "只有正式的当前场景可以查看行为视图。");
      const current = await verifyScenarioRecord(project.projectId, record.id, project.root, this.home);
      const profile = await ensureProfileWithinState(project, this.home);
      return { record: current, ...renderBehaviorView(current, profile) };
    });
  }

  async projectDocument(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      await this.reviewStaleWithinState(project);
      const profile = await ensureProfileWithinState(project, this.home);
      const [baseline, relations, scenarios, memories, conflicts] = await Promise.all([
        searchBaseline(project.projectId, "", this.home, { includeInactive: true }),
        searchRelationRecords(project.projectId, "", this.home, { includeInactive: true }),
        searchScenarioRecords(project.projectId, "", this.home, { includeInactive: true }),
        searchMemories(project.projectId, "", this.home, { includeInactive: true }),
        listConflicts(project.projectId, this.home),
      ]);
      const model = buildCognitiveModel({
        project,
        profile,
        baseline,
        relations,
        scenarios,
        memories,
        conflicts,
      });
      const planned = planProjectDocuments(model);
      const generated = await persistProjectDocuments(project.projectId, planned, this.home);
      const availableModules = model.modules
        .map((module) => ({
          moduleId: module.moduleId,
          moduleKey: module.moduleKey,
          label: moduleDisplayLabel(module),
          aliases: module.aliases || [],
        }))
        .sort((left, right) => codePointCompare(left.moduleKey, right.moduleKey));
      const reference = String(input.module || "").normalize("NFKC").trim().toLowerCase();
      const selectedModule = reference
        ? availableModules.find((module) => [
            module.moduleId,
            module.moduleKey,
            module.label,
            ...module.aliases,
          ].some((value) => String(value).normalize("NFKC").trim().toLowerCase() === reference))
        : null;
      if (reference && !selectedModule) {
        throw new CompassError("record_not_found", "未找到模块认知页。", {
          module: input.module,
          availableModules,
        });
      }
      const sectionId = selectedModule ? `module:${selectedModule.moduleId}` : "overview";
      const section = planned.find((item) => item.sectionId === sectionId);
      if (!section) throw new CompassError("record_not_found", "未找到派生文档 section。", { sectionId });
      const moduleIndex = selectedModule
        ? availableModules.findIndex((module) => module.moduleId === selectedModule.moduleId)
        : -1;
      const suggestedModule = selectedModule
        ? availableModules[moduleIndex + 1]
        : availableModules[0];
      return {
        projectId: project.projectId,
        sectionId,
        documentType: section.documentType,
        module: selectedModule,
        markdown: section.markdown,
        path: join(generated.documentsRoot, section.outputPath),
        manifestPath: generated.manifestPath,
        rebuiltSectionIds: generated.rebuiltSectionIds,
        reusedSectionIds: generated.reusedSectionIds,
        removedSectionIds: generated.removedSectionIds,
        availableModules,
        suggestedCall: suggestedModule ? {
          tool: "get_project_document",
          arguments: { cwd: project.root, module: suggestedModule.moduleKey },
        } : null,
        warnings: generated.warnings,
      };
    });
  }

  async doctor(input) {
    const project = input.cwd ? await this.project(input) : null;
    const issues = [];
    await mkdir(this.home, { recursive: true, mode: 0o700 });
    await readJson(registryPath(this.home), { schemaVersion: SCHEMA_VERSION, projects: {} });
    const staleLocks = [];
    async function walk(dir) {
      let entries = [];
      try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) await walk(path);
        else if (entry.name.endsWith(".lock") && Date.now() - (await stat(path)).mtimeMs > 60_000) staleLocks.push(path);
      }
    }
    await walk(this.home);
    if (input.repairLocks) for (const path of staleLocks) await rm(path, { force: true });
    if (staleLocks.length) issues.push({ code: "stale_locks", count: staleLocks.length, repaired: Boolean(input.repairLocks) });
    if (project) issues.push(...await auditRevisionHistory(project.projectId, this.home));
    const status = issues.some((issue) => issue.severity === "error")
      ? "error"
      : issues.length ? "warning" : "healthy";
    return { status, project, issues };
  }

  async exportData(input) {
    const project = await this.project(input);
    const dir = projectDir(project.projectId, this.home);
    async function collect(path) {
      const result = {};
      let entries = [];
      try { entries = await readdir(path, { withFileTypes: true }); } catch { return result; }
      for (const entry of entries) {
        if (entry.name === "derived" || entry.name === "derived-index" || entry.name.endsWith(".lock")) continue;
        const full = join(path, entry.name);
        result[entry.name] = entry.isDirectory() ? await collect(full) : entry.name.endsWith(".json") ? await readJson(full) : null;
      }
      return result;
    }
    return { projectId: project.projectId, data: await collect(dir) };
  }
}
