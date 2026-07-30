#!/usr/bin/env node
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { CompassService } from "../core/service.mjs";
import { failure, CompassError } from "../core/errors.mjs";

const args = process.argv.slice(2);
const value = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

try {
  const output = value("--output");
  if (!output) throw new CompassError("invalid_input", "缺少 --output。");
  const result = await new CompassService().run("exportData", { cwd: value("--cwd") || process.cwd() });
  if (!result.ok) throw new CompassError(result.error.code, result.error.message, result.error.details);
  await writeFile(resolve(output), `${JSON.stringify(result.data, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  process.stdout.write(`${JSON.stringify({ ...result, data: { output: resolve(output) } })}\n`);
} catch (error) {
  process.stdout.write(`${JSON.stringify(failure(error))}\n`);
  process.exitCode = 1;
}
