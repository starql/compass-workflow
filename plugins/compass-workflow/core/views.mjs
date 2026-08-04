import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import { projectDir } from "./paths.mjs";
import {
  authorityLabel,
  documentStem,
  lifecycleLabel,
  moduleDisplayLabel,
  recordKindLabel,
  relationTypeLabel,
} from "./presentation.mjs";
import { findModuleIdentity } from "./profile.mjs";

function hash(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function moduleSlug(moduleName) {
  const value = String(moduleName || "").trim().toLowerCase();
  const slug = value.replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || `module-${hash(value).slice("sha256:".length, "sha256:".length + 12)}`;
}

function fingerprintRecord(record) {
  return {
    id: record.id,
    kind: record.kind,
    title: record.title,
    content: record.content,
    scope: record.scope,
    authority: record.authority,
    lifecycle: record.lifecycle,
    evidence: record.evidence,
    verification: record.verification
      ? {
          status: record.verification.status,
          issues: record.verification.issues || [],
        }
      : null,
    revision: record.revision,
    relationType: record.relationType,
    from: record.from,
    to: record.to,
    candidate: record.candidate,
  };
}

function sourceFingerprint(records, profile, scope) {
  const values = [...records]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(fingerprintRecord);
  return hash(JSON.stringify({
    records: values,
    view: {
      displayName: profile?.displayName || "",
      unknowns: profile?.coverage?.unknowns || [],
      scope,
    },
  }));
}

function escapeMermaid(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("\"", "&quot;")
    .replace(/\r?\n/g, " ");
}

function escapeTable(value) {
  return String(value || "").replaceAll("|", "\\|").replace(/\r?\n/g, " ");
}

function statusLabel(lifecycle) {
  return lifecycleLabel(lifecycle);
}

function statusWeight(lifecycle) {
  if (lifecycle === "active") return 3;
  if (lifecycle === "needs-review") return 2;
  if (lifecycle === "candidate") return 1;
  return 0;
}

function renderMermaid(relations) {
  const nodes = new Map();
  for (const relation of relations) {
    for (const endpoint of [relation.from, relation.to]) {
      const current = nodes.get(endpoint.key);
      if (!current) {
        nodes.set(endpoint.key, { endpoint, lifecycle: relation.lifecycle });
      } else if (statusWeight(relation.lifecycle) > statusWeight(current.lifecycle)) {
        current.lifecycle = relation.lifecycle;
      }
    }
  }
  const nodeIds = new Map([...nodes.keys()].map((key, index) => [key, `node_${index + 1}`]));
  const lines = ["```mermaid", "flowchart LR"];
  for (const [key, item] of nodes) {
    const detail = item.endpoint.label || "未命名节点";
    lines.push(`  ${nodeIds.get(key)}["${escapeMermaid(detail)}"]`);
  }
  relations.forEach((relation, index) => {
    lines.push(`  ${nodeIds.get(relation.from.key)} -->|"${escapeMermaid(`${relationTypeLabel(relation.relationType)} · ${statusLabel(relation.lifecycle)}`)}"| ${nodeIds.get(relation.to.key)}`);
    if (relation.lifecycle === "candidate") {
      lines.push(`  linkStyle ${index} stroke:#b7791f,stroke-width:2px,stroke-dasharray:5 4`);
    } else if (relation.lifecycle === "needs-review") {
      lines.push(`  linkStyle ${index} stroke:#c53030,stroke-width:3px,stroke-dasharray:3 3`);
    } else {
      lines.push(`  linkStyle ${index} stroke:#2f855a,stroke-width:2px`);
    }
  });
  lines.push("  classDef active fill:#e6fffa,stroke:#2f855a,color:#1a202c");
  lines.push("  classDef candidate fill:#fffaf0,stroke:#b7791f,color:#1a202c,stroke-dasharray:5 4");
  lines.push("  classDef needsReview fill:#fff5f5,stroke:#c53030,color:#1a202c,stroke-width:2px");
  for (const [key, item] of nodes) {
    const className = item.lifecycle === "needs-review" ? "needsReview" : item.lifecycle;
    lines.push(`  class ${nodeIds.get(key)} ${className}`);
  }
  lines.push("```");
  return lines;
}

function renderEvidence(records) {
  const lines = [
    "## 记录与证据",
    "",
    "| 记录 | 类型 | 状态 | 证据路径 | 记录号 |",
    "| --- | --- | --- | --- | --- |",
  ];
  if (!records.length) {
    lines.push("| - | - | 未知 | 尚未记录 | - |");
    return lines;
  }
  for (const record of records) {
    const paths = (record.evidence || []).map((item) => item.path).filter(Boolean);
    const kind = record.kind === "relation" || record.relationType
      ? `${recordKindLabel(record)}（${relationTypeLabel(record.relationType)}）`
      : recordKindLabel(record);
    lines.push(`| ${escapeTable(record.title || record.content || "未命名记录")} | ${escapeTable(kind)} | ${escapeTable(`${authorityLabel(record.authority)} / ${statusLabel(record.lifecycle)}`)} | ${escapeTable(paths.join("<br>") || "无文件证据")} | ${escapeTable(record.id)} |`);
  }
  return lines;
}

function renderUnknowns(profile, relations) {
  const unknowns = [...(profile?.coverage?.unknowns || [])];
  if (!relations.length) unknowns.unshift("当前范围尚未记录关系。");
  return [
    "## 未知区域",
    "",
    ...(unknowns.length ? unknowns.map((item) => {
      if (item && typeof item === "object") {
        const status = item.status === "resolved" ? "已解决" : "待探查";
        return `- ${escapeTable(item.content || "未命名未知区域")}（${status}）`;
      }
      return `- ${escapeTable(item)}`;
    }) : ["- 暂无明确记录的未知区域。"]),
  ];
}

function renderMarkdown(profile, records, relations, scope) {
  const module = scope.module ? findModuleIdentity(profile, scope.module) : null;
  const moduleLabel = scope.module ? moduleDisplayLabel(module || { key: scope.module, label: scope.module }) : null;
  const title = moduleLabel ? `${moduleLabel}模块地图` : `${profile?.displayName || "当前项目"}项目地图`;
  return [
    `# ${title}`,
    "",
    "> 此视图由罗盘权威记录派生，可随时重建。边上的状态分别表示当前、待确认和待复核。",
    "",
    ...renderMermaid(relations),
    "",
    ...renderEvidence(records),
    "",
    ...renderUnknowns(profile, relations),
    "",
  ].join("\n");
}

async function writeTextAtomic(path, content) {
  const tempPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, content, { mode: 0o600 });
    await rename(tempPath, path);
  } finally {
    await rm(tempPath, { force: true }).catch(() => {});
  }
}

export async function generateProjectMap(projectId, profile, baseline, relations, moduleName, home) {
  const scope = moduleName ? { module: String(moduleName).trim() } : {};
  const normalizedModule = String(scope.module || "").toLowerCase();
  const slug = moduleName ? moduleSlug(moduleName) : null;
  const viewId = moduleName ? `module-${slug}` : "project-map";
  const viewType = moduleName ? "module-map" : "project-map";
  const selectedRelations = (moduleName
    ? relations.filter((item) => [
        item.from?.module,
        item.to?.module,
        ...(item.scope?.modules || []),
      ].some((value) => String(value || "").toLowerCase() === normalizedModule))
    : relations).sort((a, b) => a.id.localeCompare(b.id));
  const selectedBaseline = moduleName
    ? baseline.filter((item) => (item.scope?.modules || [])
      .some((value) => String(value || "").toLowerCase() === normalizedModule))
    : baseline;
  const records = [...selectedBaseline, ...selectedRelations].sort((a, b) => a.id.localeCompare(b.id));
  const recordIds = records.map((item) => item.id);
  const fingerprint = sourceFingerprint(records, profile, scope);
  const dir = join(projectDir(projectId, home), "derived", "views");
  const module = moduleName ? findModuleIdentity(profile, moduleName) : null;
  const displayLabel = moduleName ? moduleDisplayLabel(module || { key: moduleName, label: moduleName }) : null;
  const markdownName = moduleName ? `${documentStem(displayLabel, "未命名模块")}模块地图.md` : "项目地图.md";
  const markdownPath = join(dir, markdownName);
  const legacyMarkdownPath = join(dir, `${viewId}.md`);
  const metadataPath = join(dir, `${viewId}.json`);
  await mkdir(dir, { recursive: true });
  let existing = null;
  try {
    existing = await readJson(metadataPath, null);
  } catch (error) {
    if (error.code !== "store_corrupt") throw error;
  }
  if (existing?.sourceFingerprint === fingerprint) {
    try {
      const markdown = await readFile(markdownPath, "utf8");
      return {
        projectId,
        viewId,
        viewType,
        scope,
        markdown,
        path: markdownPath,
        metadataPath,
        recordIds,
        reused: true,
      };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  const generatedAt = new Date().toISOString();
  const markdown = renderMarkdown(profile, records, selectedRelations, scope);
  const metadata = {
    schemaVersion: 1,
    projectId,
    viewId,
    viewType,
    scope,
    recordIds,
    sourceFingerprint: fingerprint,
    generatedAt,
  };
  await writeTextAtomic(markdownPath, markdown);
  if (legacyMarkdownPath !== markdownPath) await rm(legacyMarkdownPath, { force: true }).catch(() => {});
  await writeJsonAtomic(metadataPath, metadata);
  return {
    projectId,
    viewId,
    viewType,
    scope,
    markdown,
    path: markdownPath,
    metadataPath,
    recordIds,
    reused: false,
  };
}
