#!/usr/bin/env node
import { CompassService } from "../core/service.mjs";
import { failure, CompassError } from "../core/errors.mjs";

const commands = {
  "resolve-project": "resolveProject",
  brief: "brief",
  remember: "remember",
  propose: "propose",
  view: "view",
  revise: "revise",
  forget: "forget",
  "upsert-baseline": "upsertBaseline",
  "verify-baseline": "verifyBaseline",
  "upsert-relation": "upsertRelation",
  "search-relations": "searchRelations",
  "review-stale": "reviewStale",
  "project-map": "projectMap",
  doctor: "doctor",
  export: "exportData",
};

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function readInput() {
  if (process.stdin.isTTY) return {};
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new CompassError("invalid_input", "stdin 不是有效 JSON。");
  }
}

try {
  const command = process.argv[2];
  const action = commands[command];
  if (!action) throw new CompassError("invalid_input", "未知命令。");
  const input = {
    ...(await readInput()),
    cwd: argument("--cwd") || undefined,
    query: argument("--query") || undefined,
    module: argument("--module") || undefined,
    id: argument("--id") || undefined,
    repairLocks: process.argv.includes("--repair-locks"),
  };
  for (const key of Object.keys(input)) if (input[key] === undefined) delete input[key];
  const result = await new CompassService().run(action, input);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (!result.ok) process.exitCode = 1;
} catch (error) {
  process.stdout.write(`${JSON.stringify(failure(error))}\n`);
  process.exitCode = 1;
}
