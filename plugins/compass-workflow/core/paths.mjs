import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { CompassError } from "./errors.mjs";

export function resolveCompassHome(env = process.env) {
  return resolve(env.COMPASS_HOME || join(homedir(), ".compass"));
}

export function safeJoin(root, ...parts) {
  const target = resolve(root, ...parts);
  const rel = relative(resolve(root), target);
  if (rel.startsWith("..") || isAbsolute(rel)) throw new CompassError("invalid_input", "路径超出罗盘数据目录。");
  return target;
}

export function registryPath(home = resolveCompassHome()) {
  return safeJoin(home, "registry.json");
}

export function projectDir(projectId, home = resolveCompassHome()) {
  if (!/^prj_[a-f0-9]{20}$/.test(projectId)) throw new CompassError("invalid_input", "项目 ID 无效。");
  return safeJoin(home, "projects", projectId);
}
