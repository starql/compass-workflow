import { mkdir, readdir, stat, rm } from "node:fs/promises";
import { join } from "node:path";
import { SCHEMA_VERSION } from "./constants.mjs";
import { CompassError, failure, success } from "./errors.mjs";
import { resolveCompassHome, projectDir, registryPath } from "./paths.mjs";
import { resolveProject as resolveIdentity } from "./project-identity.mjs";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import { confirmMemory, forgetMemory, listConflicts, proposeMemory, reviseMemory, searchMemories } from "./memories.mjs";
import { reviewBaselineFacts, searchBaseline, upsertBaselineFact, verifyBaselineFact } from "./baseline.mjs";
import { getProjectBrief } from "./recall.mjs";
import { reviewRelationRecords, searchRelationRecords, upsertRelationRecord } from "./relations.mjs";
import { generateProjectMap } from "./views.mjs";

async function ensureProfile(project, home) {
  const path = join(projectDir(project.projectId, home), "profile.json");
  const now = new Date().toISOString();
  const profile = await readJson(path, {
    schemaVersion: SCHEMA_VERSION,
    projectId: project.projectId,
    displayName: project.displayName,
    summary: "",
    modules: [],
    coverage: { status: "partial", paths: [], unknowns: [] },
    createdAt: now,
    updatedAt: now,
  });
  await writeJsonAtomic(path, profile);
  return profile;
}

export class CompassService {
  constructor(options = {}) {
    this.home = options.home || resolveCompassHome(options.env);
  }

  async run(action, input = {}) {
    try {
      const data = await this[action](input);
      const truncated = Boolean(data?.truncated);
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
    return getProjectBrief(project.projectId, input.query || "", this.home);
  }

  async remember(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return confirmMemory(project.projectId, input, this.home);
  }

  async propose(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return proposeMemory(project.projectId, input, this.home);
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
    return reviseMemory(project.projectId, input.id, input, this.home);
  }

  async forget(input) {
    const project = await this.project(input);
    return forgetMemory(project.projectId, input.id, this.home);
  }

  async upsertBaseline(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return upsertBaselineFact(project.projectId, input, project.root, this.home);
  }

  async verifyBaseline(input) {
    const project = await this.project(input);
    return verifyBaselineFact(project.projectId, input.id, project.root, this.home);
  }

  async upsertRelation(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return upsertRelationRecord(project.projectId, input, project.root, this.home);
  }

  async searchRelations(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
    return searchRelationRecords(project.projectId, input.query || "", this.home, { module: input.module });
  }

  async reviewStale(input) {
    const project = await this.project(input);
    await ensureProfile(project, this.home);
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
    const profile = await ensureProfile(project, this.home);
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
