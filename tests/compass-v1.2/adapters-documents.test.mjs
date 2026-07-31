import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import test from "node:test";
import {
  createFixture,
  pluginRoot,
} from "../compass-v1/helpers.mjs";

function runCliFromStdin(command, cwd, env, payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [join(pluginRoot, "scripts", "compass-cli.mjs"), command],
      { cwd, env, stdio: ["pipe", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("exit", (code) => {
      try {
        resolve({ code, envelope: JSON.parse(stdout), stderr });
      } catch (error) {
        reject(new Error(`CLI 未返回 JSON：${stdout}\n${stderr}`, { cause: error }));
      }
    });
    child.stdin.end(`${JSON.stringify(payload)}\n`);
  });
}

test("三个 1.2 CLI 命令仅通过 stdin 也保留完整 payload", async (t) => {
  const fixture = await createFixture(t);
  const coverage = await runCliFromStdin(
    "update-coverage",
    fixture.projectRoot,
    fixture.env,
    {
      cwd: fixture.projectRoot,
      observedPaths: ["src"],
      unknowns: [{
        content: "尚未探查独立模块",
        modules: ["standalone"],
        paths: ["src"],
      }],
    },
  );
  assert.equal(coverage.code, 0);
  assert.equal(coverage.envelope.ok, true);

  const module = await runCliFromStdin(
    "upsert-project-module",
    fixture.projectRoot,
    fixture.env,
    {
      cwd: fixture.projectRoot,
      key: "standalone",
      label: "Standalone",
    },
  );
  assert.equal(module.code, 0);
  assert.equal(module.envelope.data.key, "standalone");

  const document = await runCliFromStdin(
    "project-document",
    fixture.projectRoot,
    fixture.env,
    {
      cwd: fixture.projectRoot,
      module: "standalone",
    },
  );
  assert.equal(document.code, 0);
  assert.equal(document.envelope.ok, true);
  assert.equal(document.envelope.data.module.moduleId, module.envelope.data.id);

  const invalid = await runCliFromStdin(
    "update-coverage",
    fixture.projectRoot,
    fixture.env,
    {
      cwd: fixture.projectRoot,
      observedPaths: "src",
    },
  );
  assert.equal(invalid.code, 1);
  assert.equal(invalid.envelope.error.code, "invalid_input");
});
