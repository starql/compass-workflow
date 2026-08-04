import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  open,
  readFile,
  realpath,
  rename,
  rm,
  unlink,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import { CompassError } from "./errors.mjs";
import { projectDir } from "./paths.mjs";

const MANIFEST_SCHEMA_VERSION = 1;
const GENERATOR_VERSION = 1;
const RESERVED_OUTPUT_PATHS = new Set(["manifest.json", ".document-store.lock"]);

function compareCodePoints(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort(compareCodePoints)
      .map((key) => [key, canonicalize(value[key])]),
  );
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function fingerprint(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function assertWithin(root, target) {
  const path = relative(root, target);
  if (path.startsWith("..") || isAbsolute(path)) {
    throw new CompassError("invalid_input", "派生文档路径超出项目存储目录。");
  }
}

async function readEntry(path) {
  try {
    return await lstat(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function ensureCanonicalDirectory(root, segments) {
  let current = root;
  for (const segment of segments) {
    if (typeof segment !== "string" || !segment || segment === "." || segment === ".."
      || /[\u0000-\u001f\u007f/\\]/.test(segment)) {
      throw new CompassError("invalid_input", "派生文档目录名称无效。");
    }
    const next = join(current, segment);
    let entry = await readEntry(next);
    if (!entry) {
      await mkdir(next, { mode: 0o700 }).catch((error) => {
        if (error.code !== "EEXIST") throw error;
      });
      entry = await readEntry(next);
    }
    if (!entry?.isDirectory() || entry.isSymbolicLink()) {
      throw new CompassError("invalid_input", "派生文档目录包含不安全的符号链接。", { path: next });
    }
    const canonical = await realpath(next);
    assertWithin(root, canonical);
    current = canonical;
  }
  return current;
}

function outputSegments(outputPath) {
  if (
    typeof outputPath !== "string"
    || !outputPath
    || isAbsolute(outputPath)
    || outputPath.includes("\\")
  ) {
    throw new CompassError("invalid_input", "派生文档输出路径无效。", { outputPath });
  }
  const segments = outputPath.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new CompassError("invalid_input", "派生文档输出路径无效。", { outputPath });
  }
  return segments;
}

async function resolveOwnedOutput(documentsRoot, outputPath, options = {}) {
  const segments = outputSegments(outputPath);
  const parentSegments = segments.slice(0, -1);
  let parent = documentsRoot;
  if (parentSegments.length) {
    if (options.createParents) {
      parent = await ensureCanonicalDirectory(documentsRoot, parentSegments);
    } else {
      for (const segment of parentSegments) {
        const next = join(parent, segment);
        const entry = await readEntry(next);
        if (!entry) return join(documentsRoot, ...segments);
        if (!entry.isDirectory() || entry.isSymbolicLink()) {
          throw new CompassError("invalid_input", "派生文档路径包含不安全的符号链接。", { outputPath });
        }
        parent = await realpath(next);
        assertWithin(documentsRoot, parent);
      }
    }
  }
  const target = join(parent, segments.at(-1));
  assertWithin(documentsRoot, target);
  const entry = await readEntry(target);
  if (entry?.isSymbolicLink() || entry?.isDirectory()) {
    throw new CompassError("invalid_input", "派生文档输出不是安全的普通文件。", { outputPath });
  }
  return target;
}

async function writeTextAtomic(path, content) {
  const tempPath = join(dirname(path), `.${randomUUID()}.tmp`);
  let temp;
  try {
    temp = await open(tempPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    await temp.writeFile(content);
    await temp.sync();
    await temp.close();
    temp = null;
    const existing = await readEntry(path);
    if (existing?.isSymbolicLink() || existing?.isDirectory()) {
      throw new CompassError("invalid_input", "派生文档输出不是安全的普通文件。", { path });
    }
    await rename(tempPath, path);
    await chmod(path, 0o600);
  } finally {
    await temp?.close().catch(() => {});
    await rm(tempPath, { force: true }).catch(() => {});
  }
}

async function prepareRoots(projectId, home) {
  projectDir(projectId, home);
  await mkdir(home, { recursive: true, mode: 0o700 });
  const canonicalHome = await realpath(home);
  const canonicalProjectRoot = await ensureCanonicalDirectory(canonicalHome, ["projects", projectId]);
  const documentsRoot = await ensureCanonicalDirectory(canonicalProjectRoot, ["derived", "documents"]);
  return { canonicalProjectRoot, documentsRoot };
}

async function acquireDocumentStoreLock(documentsRoot, projectId) {
  const path = join(documentsRoot, ".document-store.lock");
  let handle;
  try {
    handle = await open(path, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
    await handle.sync();
    return { path, handle };
  } catch (error) {
    await handle?.close().catch(() => {});
    if (handle) await rm(path, { force: true }).catch(() => {});
    if (error.code === "EEXIST") {
      throw new CompassError("store_busy", "罗盘派生文档正在被另一个进程更新。", { projectId });
    }
    throw error;
  }
}

async function readManifest(documentsRoot, projectId) {
  const path = await resolveOwnedOutput(documentsRoot, "manifest.json");
  const entry = await readEntry(path);
  if (!entry) return { path, manifest: null, corrupt: false };
  try {
    const manifest = JSON.parse(await readFile(path, "utf8"));
    if (
      manifest?.schemaVersion !== MANIFEST_SCHEMA_VERSION
      || manifest?.projectId !== projectId
      || !Array.isArray(manifest?.sections)
    ) {
      return { path, manifest: null, corrupt: true };
    }
    return { path, manifest, corrupt: false };
  } catch (error) {
    if (error instanceof SyntaxError) return { path, manifest: null, corrupt: true };
    throw error;
  }
}

/**
 * 只读查询已生成文档的 source key 依赖；不存在或不可用的清单不影响主流程。
 */
export async function readDocumentDependencies(projectId, sourceKeys, home) {
  const requested = [...new Set((sourceKeys || []).filter((key) => typeof key === "string" && key))]
    .sort(compareCodePoints);
  const manifestPath = join(projectDir(projectId, home), "derived", "documents", "manifest.json");
  const unavailable = () => ({
    dependencies: Object.fromEntries(requested.map((key) => [key, []])),
    warnings: [{
      code: "document_dependency_unavailable",
      message: "派生文档依赖清单不可用，已省略受影响文档提示。",
    }],
  });
  try {
    const entry = await readEntry(manifestPath);
    if (!entry || entry.isSymbolicLink() || !entry.isFile()) return unavailable();
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    if (
      manifest?.schemaVersion !== MANIFEST_SCHEMA_VERSION
      || manifest?.projectId !== projectId
      || !manifest?.dependencies
      || typeof manifest.dependencies !== "object"
      || Array.isArray(manifest.dependencies)
    ) {
      return unavailable();
    }
    const dependencies = {};
    for (const key of requested) {
      const sectionIds = manifest.dependencies[key];
      if (sectionIds !== undefined && !Array.isArray(sectionIds)) return unavailable();
      dependencies[key] = [...new Set((sectionIds || []).filter((id) => typeof id === "string" && id))]
        .sort(compareCodePoints);
    }
    return { dependencies, warnings: [] };
  } catch {
    return unavailable();
  }
}

function normalizeSections(sections) {
  if (!Array.isArray(sections) || !sections.length) {
    throw new CompassError("invalid_input", "至少需要一个派生文档 section。");
  }
  const ids = new Set();
  const outputs = new Set();
  return sections.map((section) => {
    if (!section?.sectionId || !section?.outputPath || typeof section?.markdown !== "string") {
      throw new CompassError("invalid_input", "派生文档 section 不完整。");
    }
    outputSegments(section.outputPath);
    if (RESERVED_OUTPUT_PATHS.has(section.outputPath)) {
      throw new CompassError("invalid_input", "派生文档输出路径属于存储保留文件。", {
        outputPath: section.outputPath,
      });
    }
    if (ids.has(section.sectionId) || outputs.has(section.outputPath)) {
      throw new CompassError("invalid_input", "派生文档 section 或输出路径重复。");
    }
    ids.add(section.sectionId);
    outputs.add(section.outputPath);
    const sourceKeys = [...new Set(section.sourceKeys || [])].sort(compareCodePoints);
    return {
      ...section,
      sourceKeys,
      sourceFingerprint: fingerprint(canonicalJson({
        documentType: section.documentType,
        moduleId: section.moduleId || null,
        sourceKeys,
        sourceProjection: section.sourceProjection ?? { markdown: section.markdown },
      })),
      outputFingerprint: fingerprint(section.markdown),
    };
  }).sort((left, right) => compareCodePoints(left.sectionId, right.sectionId));
}

function buildDependencies(sections) {
  const dependencies = {};
  for (const section of sections) {
    for (const sourceKey of section.sourceKeys) {
      dependencies[sourceKey] ||= [];
      dependencies[sourceKey].push(section.sectionId);
    }
  }
  return Object.fromEntries(
    Object.entries(dependencies)
      .sort(([left], [right]) => compareCodePoints(left, right))
      .map(([key, value]) => [key, [...new Set(value)].sort(compareCodePoints)]),
  );
}

async function removeOwnedOutput(documentsRoot, item, warnings) {
  try {
    const path = await resolveOwnedOutput(documentsRoot, item.outputPath);
    await unlink(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return true;
    warnings.push({
      code: "orphan_remove_failed",
      sectionId: item.sectionId || null,
      outputPath: item.outputPath,
      message: error instanceof CompassError ? error.message : "无法删除旧派生文档。",
    });
    return false;
  }
}

export async function persistProjectDocuments(projectId, plannedSections, home) {
  const sections = normalizeSections(plannedSections);
  const { documentsRoot } = await prepareRoots(projectId, home);
  const lock = await acquireDocumentStoreLock(documentsRoot, projectId);
  try {
  const { path: manifestPath, manifest: previous, corrupt } = await readManifest(documentsRoot, projectId);
  const previousSections = new Map((previous?.sections || []).map((section) => [section.sectionId, section]));
  const rebuiltSectionIds = [];
  const reusedSectionIds = [];
  const removedSectionIds = [];
  const warnings = [];
  const nextSections = [];
  const now = new Date().toISOString();

  for (const section of sections) {
    const old = previousSections.get(section.sectionId);
    const outputPath = await resolveOwnedOutput(documentsRoot, section.outputPath, { createParents: true });
    let reusable = !corrupt
      && old?.sourceFingerprint === section.sourceFingerprint
      && old?.outputFingerprint === section.outputFingerprint
      && old?.outputPath === section.outputPath;
    if (reusable) {
      try {
        reusable = fingerprint(await readFile(outputPath, "utf8")) === old.outputFingerprint;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        reusable = false;
      }
    }
    if (reusable) {
      reusedSectionIds.push(section.sectionId);
      nextSections.push(old);
    } else {
      await writeTextAtomic(outputPath, section.markdown);
      rebuiltSectionIds.push(section.sectionId);
      nextSections.push({
        sectionId: section.sectionId,
        documentType: section.documentType,
        moduleId: section.moduleId || null,
        outputPath: section.outputPath,
        sourceKeys: section.sourceKeys,
        sourceFingerprint: section.sourceFingerprint,
        outputFingerprint: section.outputFingerprint,
        generatedAt: now,
      });
    }
  }

  const plannedIds = new Set(sections.map((section) => section.sectionId));
  const plannedOutputPaths = new Set(sections.map((section) => section.outputPath));
  const pending = [
    ...(previous?.pendingRemovals || []),
    ...(previous?.sections || []).filter((section) => {
      const planned = sections.find((item) => item.sectionId === section.sectionId);
      return !planned || planned.outputPath !== section.outputPath;
    }),
  ];
  const pendingRemovals = [];
  const seenRemovalPaths = new Set();
  for (const item of pending) {
    if (!item?.outputPath || seenRemovalPaths.has(item.outputPath)) continue;
    seenRemovalPaths.add(item.outputPath);
    if (plannedOutputPaths.has(item.outputPath)) {
      if (item.sectionId && !plannedIds.has(item.sectionId)) removedSectionIds.push(item.sectionId);
      continue;
    }
    if (await removeOwnedOutput(documentsRoot, item, warnings)) {
      if (item.sectionId) removedSectionIds.push(item.sectionId);
    } else {
      pendingRemovals.push({ sectionId: item.sectionId || null, outputPath: item.outputPath });
    }
  }

  const manifest = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    generatorVersion: GENERATOR_VERSION,
    projectId,
    sections: nextSections.sort((left, right) => compareCodePoints(left.sectionId, right.sectionId)),
    dependencies: buildDependencies(sections),
    pendingRemovals,
    generatedAt: now,
  };
  const shouldWriteManifest = !previous
    || corrupt
    || rebuiltSectionIds.length > 0
    || removedSectionIds.length > 0
    || canonicalJson(previous.pendingRemovals || []) !== canonicalJson(pendingRemovals)
    || canonicalJson(previous.dependencies || {}) !== canonicalJson(manifest.dependencies)
    || canonicalJson(previous.sections || []) !== canonicalJson(manifest.sections);
  if (shouldWriteManifest) {
    await writeTextAtomic(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  return {
    documentsRoot,
    manifestPath,
    manifest: shouldWriteManifest ? manifest : previous,
    rebuiltSectionIds,
    reusedSectionIds,
    removedSectionIds: [...new Set(removedSectionIds)].sort(compareCodePoints),
    warnings,
  };
  } finally {
    await lock.handle.close().catch(() => {});
    await rm(lock.path, { force: true }).catch(() => {});
  }
}

export const documentStoreInternals = {
  canonicalJson,
  fingerprint,
  outputSegments,
};
