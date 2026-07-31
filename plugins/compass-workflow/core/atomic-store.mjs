import { constants } from "node:fs";
import { link, lstat, mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { CompassError } from "./errors.mjs";

export async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT" && fallback !== undefined) return structuredClone(fallback);
    if (error instanceof SyntaxError) throw new CompassError("store_corrupt", "罗盘 JSON 数据损坏。", { path });
    throw error;
  }
}

export async function writeJsonAtomic(path, value, options = {}) {
  await mkdir(dirname(path), { recursive: true });
  const lockPath = `${path}.lock`;
  const tempPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  let lock;
  let temp;
  try {
    try {
      lock = await open(lockPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    } catch (error) {
      if (error.code === "EEXIST") throw new CompassError("store_busy", "罗盘数据正在被另一个进程写入。", { path });
      throw error;
    }
    await lock.writeFile(JSON.stringify({ pid: process.pid, createdAt: new Date().toISOString() }));
    await lock.sync();
    temp = await open(tempPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    await temp.writeFile(`${JSON.stringify(value, null, 2)}\n`);
    await temp.sync();
    if (options.beforeRename) await options.beforeRename();
    await temp.close();
    temp = null;
    await rename(tempPath, path);
  } finally {
    await temp?.close().catch(() => {});
    await rm(tempPath, { force: true }).catch(() => {});
    await lock?.close().catch(() => {});
    if (lock) await rm(lockPath, { force: true }).catch(() => {});
  }
}

function compareCodePoint(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort(compareCodePoint)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * 通过 hard link 发布不可变 JSON。目标已存在时只接受完全相同的内容，
 * 因此进程中断或并发重试不会覆盖已发布的 revision snapshot。
 */
export async function writeImmutableJson(path, value, options = {}) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tempPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
  let temp;
  try {
    temp = await open(tempPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    await temp.writeFile(`${JSON.stringify(value, null, 2)}\n`);
    await temp.sync();
    await temp.close();
    temp = null;
    if (options.beforeLink) await options.beforeLink();
    try {
      await link(tempPath, path);
      return { path, created: true, reused: false };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const entry = await lstat(path);
      if (!entry.isFile() || entry.isSymbolicLink()) {
        throw new CompassError("invalid_input", "不可变 JSON 目标不是安全的普通文件。", { path });
      }
      const existing = await readJson(path);
      if (canonicalJson(existing) !== canonicalJson(value)) {
        throw new CompassError("store_corrupt", "不可变 JSON 与既有内容冲突。", { path });
      }
      return { path, created: false, reused: true };
    }
  } finally {
    await temp?.close().catch(() => {});
    await rm(tempPath, { force: true }).catch(() => {});
  }
}

export const writeJsonExclusive = writeImmutableJson;
