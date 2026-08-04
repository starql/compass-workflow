import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { realpath } from "node:fs/promises";
import { SCHEMA_VERSION } from "./constants.mjs";
import { readJson, writeJsonAtomic } from "./atomic-store.mjs";
import { CompassError } from "./errors.mjs";
import { registryPath } from "./paths.mjs";

const execFileAsync = promisify(execFile);

async function git(cwd, args) {
  try {
    return (await execFileAsync("git", args, { cwd, encoding: "utf8" })).stdout.trim();
  } catch {
    return "";
  }
}

export function normalizeRemote(input) {
  if (!input) return "";
  let value = input.trim().replace(/^git@([^:]+):/, "ssh://git@$1/");
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const path = url.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "");
    return `${host}/${path.toLowerCase()}`;
  } catch {
    return value.replace(/[?#].*$/, "").replace(/\.git$/i, "").toLowerCase();
  }
}

function hash(value) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

export function projectIdForIdentity(identity) {
  return `prj_${identity.fingerprint.slice("sha256:".length, "sha256:".length + 20)}`;
}

function workspaceBindingId(root) {
  return `ws_${hash(`workspace:${root}`).slice("sha256:".length, "sha256:".length + 20)}`;
}

function isWithin(root, target) {
  const path = relative(root, target);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

export async function inspectProjectIdentity(cwd) {
  const canonicalInput = await realpath(resolve(cwd));
  const rootText = await git(canonicalInput, ["rev-parse", "--show-toplevel"]);
  if (!rootText) {
    return { root: canonicalInput, kind: "path", fingerprint: hash(`path:${canonicalInput}`) };
  }
  const root = await realpath(rootText);
  const remote = normalizeRemote(await git(root, ["remote", "get-url", "origin"]));
  if (remote) return { root, kind: "git-remote", fingerprint: hash(`remote:${remote}`) };
  const common = await git(root, ["rev-parse", "--git-common-dir"]);
  const firstCommit = await git(root, ["rev-list", "--max-parents=0", "HEAD"]);
  if (common && firstCommit) return { root, kind: "git-local", fingerprint: hash(`git:${resolve(root, common)}:${firstCommit}`) };
  return { root, kind: "path", fingerprint: hash(`path:${root}`) };
}

export async function resolveProject(cwd, home) {
  const identity = await inspectProjectIdentity(cwd);
  const id = projectIdForIdentity(identity);
  const path = registryPath(home);
  const registry = await readJson(path, { schemaVersion: SCHEMA_VERSION, projects: {} });
  const now = new Date().toISOString();
  const existing = registry.projects[id];
  registry.projects[id] = {
    projectId: id,
    displayName: existing?.displayName || basename(identity.root),
    identity: { kind: identity.kind, fingerprint: identity.fingerprint },
    knownRoots: [...new Set([...(existing?.knownRoots || []), identity.root])],
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  await writeJsonAtomic(path, registry);
  return { ...registry.projects[id], root: identity.root };
}

export async function validateWorkspaceBinding(workspaceCwd, project) {
  const workspaceRoot = await realpath(resolve(workspaceCwd));
  if (!isWithin(workspaceRoot, project.root)) {
    throw new CompassError("invalid_input", "工作区入口必须是目标 Git 项目的祖先目录。");
  }
  return workspaceRoot;
}

export async function bindWorkspaceToProject(workspaceCwd, project, home) {
  const workspaceRoot = await validateWorkspaceBinding(workspaceCwd, project);
  const path = registryPath(home);
  const registry = await readJson(path, { schemaVersion: SCHEMA_VERSION, projects: {} });
  const now = new Date().toISOString();
  const id = workspaceBindingId(workspaceRoot);
  const existing = registry.workspaceBindings?.[id];
  registry.workspaceBindings = {
    ...(registry.workspaceBindings || {}),
    [id]: {
      id,
      workspaceRoot,
      projectId: project.projectId,
      projectRoot: project.root,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    },
  };
  await writeJsonAtomic(path, registry);
  return registry.workspaceBindings[id];
}

export async function resolveWorkspaceBinding(cwd, home) {
  const currentRoot = await realpath(resolve(cwd));
  const registry = await readJson(registryPath(home), { schemaVersion: SCHEMA_VERSION, projects: {} });
  const binding = Object.values(registry.workspaceBindings || {})
    .filter((item) => item && isWithin(item.workspaceRoot, currentRoot))
    .sort((left, right) => right.workspaceRoot.length - left.workspaceRoot.length)[0];
  if (!binding) return null;
  const identity = await inspectProjectIdentity(binding.projectRoot);
  if (projectIdForIdentity(identity) !== binding.projectId) return null;
  const registered = registry.projects?.[binding.projectId];
  if (!registered) return null;
  return {
    ...registered,
    root: identity.root,
    workspaceRoot: binding.workspaceRoot,
    workspaceBinding: binding,
    resolution: "workspace-binding",
  };
}
