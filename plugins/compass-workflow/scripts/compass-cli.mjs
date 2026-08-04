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
  "propose-knowledge": "proposeKnowledge",
  "list-candidates": "listCandidates",
  "confirm-candidate": "confirmCandidate",
  "reject-candidate": "rejectCandidate",
  "review-stale": "reviewStale",
  "project-map": "projectMap",
  "update-coverage": "updateCoverage",
  "upsert-project-module": "upsertProjectModule",
  "project-document": "projectDocument",
  "review-queue": "getReviewQueue",
  "propose-record-maintenance": "proposeRecordMaintenance",
  "list-record-maintenance-candidates": "listRecordMaintenanceCandidates",
  "confirm-record-maintenance": "confirmRecordMaintenance",
  "reject-record-maintenance": "rejectRecordMaintenance",
  "record-history": "recordHistory",
  "behavior-view": "behaviorView",
  "auto-learning": "configureAutoLearning",
  "complete-auto-learning": "completeAutoLearningCycle",
  doctor: "doctor",
  export: "exportData",
};

function argument(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function assignArgument(input, key, name) {
  if (!process.argv.includes(name)) return;
  input[key] = argument(name);
}

function assignDecimalArgument(input, key, name) {
  if (!process.argv.includes(name)) return;
  input[key] = Number(argument(name));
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
  const input = await readInput();
  assignArgument(input, "cwd", "--cwd");
  assignArgument(input, "workspaceCwd", "--workspace-cwd");
  assignArgument(input, "query", "--query");
  assignArgument(input, "module", "--module");
  assignArgument(input, "moduleId", "--module-id");
  assignArgument(input, "id", "--id");
  assignArgument(input, "recordId", "--record-id");
  assignArgument(input, "cursor", "--cursor");
  assignDecimalArgument(input, "limit", "--limit");
  if (process.argv.includes("--enable")) input.enabled = true;
  if (process.argv.includes("--disable")) input.enabled = false;
  assignArgument(input, "mode", "--mode");
  if (process.argv.includes("--repair-locks")) input.repairLocks = true;
  const result = await new CompassService().run(action, input);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (!result.ok) process.exitCode = 1;
} catch (error) {
  process.stdout.write(`${JSON.stringify(failure(error))}\n`);
  process.exitCode = 1;
}
