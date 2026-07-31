import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import test from "node:test";
import { createFixture, pluginRoot } from "../compass-v1/helpers.mjs";

function runCli(command, cwd, env, payload, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [join(pluginRoot, "scripts", "compass-cli.mjs"), command, ...args],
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

test("维护 CLI 保留 stdin 的完整 payload，并转换 --limit", async (t) => {
  const fixture = await createFixture(t);
  const listed = await runCli(
    "list-record-maintenance-candidates",
    fixture.projectRoot,
    fixture.env,
    { cwd: fixture.projectRoot },
    ["--limit", "20"],
  );

  assert.equal(listed.code, 0);
  assert.equal(listed.envelope.ok, true);
  assert.deepEqual(listed.envelope.data.items, []);

  const invalid = await runCli(
    "review-queue",
    fixture.projectRoot,
    fixture.env,
    { cwd: fixture.projectRoot },
    ["--limit", "1.5"],
  );
  assert.equal(invalid.code, 1);
  assert.equal(invalid.envelope.ok, false);
  assert.equal(invalid.envelope.error.code, "invalid_input");
});

test("维护 CLI 支持 --record-id 和不透明 --cursor", async (t) => {
  const fixture = await createFixture(t);
  const history = await runCli(
    "record-history",
    fixture.projectRoot,
    fixture.env,
    { cwd: fixture.projectRoot, targetKind: "baseline-fact" },
    ["--record-id", "base_missing"],
  );
  assert.equal(history.code, 1);
  assert.equal(history.envelope.error.code, "record_not_found");

  const listed = await runCli(
    "list-record-maintenance-candidates",
    fixture.projectRoot,
    fixture.env,
    { cwd: fixture.projectRoot },
    ["--cursor", "opaque-cursor"],
  );
  assert.equal(listed.code, 1);
  assert.equal(listed.envelope.error.code, "invalid_input");
});
