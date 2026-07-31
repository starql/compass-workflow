import { mkdir, readdir, stat, rm } from "node:fs/promises";
import { join } from "node:path";
import { SCHEMA_VERSION } from "./constants.mjs";
import { CompassError, failure, success } from "./errors.mjs";
import { resolveCompassHome, projectDir, registryPath } from "./paths.mjs";
import { resolveProject as resolveIdentity } from "./project-identity.mjs";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import {
  ensureModuleIdentity,
  ensureProfile,
  ensureProfileWithinState,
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
  reviseMemory,
  saveCandidateMemory,
  searchMemories,
} from "./memories.mjs";
import { reviewBaselineFacts, searchBaseline, upsertBaselineFact, verifyBaselineFact } from "./baseline.mjs";
import {
  confirmCandidateRecord,
  listCandidateRecords,
  planCandidate,
  recordCandidateConflict,
  rejectCandidateRecord,
} from "./candidates.mjs";
import { getProjectBrief } from "./recall.mjs";
import { reviewRelationRecords, searchRelationRecords, upsertRelationRecord } from "./relations.mjs";
import { generateProjectMap } from "./views.mjs";
import { buildCognitiveModel, codePointCompare } from "./cognitive-model.mjs";
import { planProjectDocuments } from "./documents.mjs";
import { persistProjectDocuments } from "./document-store.mjs";
import { validateCompassAction } from "./validation.mjs";

async function withProjectMutation(project, home, action) {
  return withProjectStateLock(project.projectId, home, async () => {
    await ensureProfileWithinState(project, home);
    return action();
  });
}

export class CompassService {
  constructor(options = {}) {
    this.home = options.home || resolveCompassHome(options.env);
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

  async brief(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return getProjectBrief(project.projectId, input.query || "", this.home, project);
  }

  async remember(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      const record = await confirmMemory(project.projectId, input, this.home);
      await registerRecordModulesWithinState(project, this.home, record);
      return record;
    });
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
      ];
      const planned = planCandidate(project.projectId, proposal, records);
      if (planned.action === "noop") {
        return {
          action: planned.action,
          reasonCode: planned.reasonCode,
          matchedRecordIds: planned.matchedRecordIds,
          record: null,
        };
      }

      let record;
      if (planned.draft.kind === "experience") {
        record = await saveCandidateMemory(project.projectId, planned.draft, this.home);
      } else if (planned.draft.kind === "baseline-fact") {
        record = await upsertBaselineFact(project.projectId, planned.draft, project.root, this.home);
      } else {
        record = await upsertRelationRecord(project.projectId, planned.draft, project.root, this.home);
      }
      if (planned.action === "mark-conflict") {
        await recordCandidateConflict(project.projectId, [...planned.matchedRecordIds, record.id], this.home);
      }
      await registerRecordModulesWithinState(project, this.home, record);
      return {
        action: planned.action,
        reasonCode: planned.reasonCode,
        matchedRecordIds: planned.matchedRecordIds,
        record,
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
    const records = [...baseline, ...relations];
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
    };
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

  async projectDocument(input) {
    const project = await this.project(input);
    return withProjectMutation(project, this.home, async () => {
      await this.reviewStaleWithinState(project);
      const profile = await ensureProfileWithinState(project, this.home);
      const [baseline, relations, memories, conflicts] = await Promise.all([
        searchBaseline(project.projectId, "", this.home, { includeInactive: true }),
        searchRelationRecords(project.projectId, "", this.home, { includeInactive: true }),
        searchMemories(project.projectId, "", this.home, { includeInactive: true }),
        listConflicts(project.projectId, this.home),
      ]);
      const model = buildCognitiveModel({
        project,
        profile,
        baseline,
        relations,
        memories,
        conflicts,
      });
      const planned = planProjectDocuments(model);
      const generated = await persistProjectDocuments(project.projectId, planned, this.home);
      const availableModules = model.modules
        .map((module) => ({
          moduleId: module.moduleId,
          moduleKey: module.moduleKey,
          label: module.label,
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
    return { status: issues.length ? "warning" : "healthy", project, issues };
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
