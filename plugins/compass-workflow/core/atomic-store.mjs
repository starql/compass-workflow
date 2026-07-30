import { constants } from "node:fs";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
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
