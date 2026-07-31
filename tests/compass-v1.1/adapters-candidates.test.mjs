import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import test from "node:test";
import {
  createFixture,
  pluginRoot,
} from "../compass-v1/helpers.mjs";

function candidateProposal(overrides = {}) {
  return {
    targetKind: "experience",
    eventType: "user-correction",
    title: "认证模块禁止隐式刷新令牌",
    content: "认证模块只接受调用方显式提供的令牌，不执行隐式刷新。",
    scope: {
      modules: ["auth"],
      paths: ["src/service.mjs"],
    },
    source: {
      type: "user-statement",
      reference: "adapter-candidate-test",
    },
    value: {
      futureUseful: true,
      hardToRecompute: true,
      specific: true,
      scoped: true,
    },
    ...overrides,
  };
}

class McpClient {
  constructor({ cwd, env }) {
    this.child = spawn(
      process.execPath,
      [join(pluginRoot, "mcp", "dist", "server.mjs")],
      {
        cwd,
        env,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = "";
    this.stderr = "";
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => this.handle(chunk));
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk) => {
      this.stderr += chunk;
    });
  }

  handle(chunk) {
    this.buffer += chunk;
    while (this.buffer.includes("\n")) {
      const newline = this.buffer.indexOf("\n");
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      const pending = this.pending.get(message.id);
      if (!pending) continue;
      clearTimeout(pending.timer);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(JSON.stringify(message.error)));
      else pending.resolve(message.result);
    }
  }

  request(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`等待 MCP ${method} 超时：${this.stderr}`));
      }, 5_000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  notify(method, params = {}) {
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`);
  }

  async initialize() {
    await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: {
        name: "compass-v1.1-adapter-test",
        version: "1.1.0",
      },
    });
    this.notify("notifications/initialized");
  }

  async callTool(name, args) {
    const result = await this.request("tools/call", {
      name,
      arguments: args,
    });
    const text = result.content?.find((item) => item.type === "text")?.text;
    assert.equal(typeof text, "string");
    return {
      transport: result,
      envelope: JSON.parse(text),
    };
  }

  async close() {
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    this.child.stdin.end();
    this.child.kill("SIGTERM");
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 1_000);
      this.child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

function runCli(command, cwd, env, input = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        join(pluginRoot, "scripts", "compass-cli.mjs"),
        command,
        "--cwd",
        cwd,
      ],
      {
        cwd,
        env,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      try {
        const envelope = JSON.parse(stdout);
        resolve({ code, envelope, stderr });
      } catch (error) {
        reject(new Error(`CLI 未返回 JSON：${stdout}\n${stderr}`, { cause: error }));
      }
    });
    child.stdin.end(`${JSON.stringify(input)}\n`);
  });
}

test("MCP 暴露候选提议、查看、确认和拒绝闭环", async (t) => {
  const fixture = await createFixture(t);
  const client = new McpClient({
    cwd: fixture.projectRoot,
    env: fixture.env,
  });
  t.after(() => client.close());
  await client.initialize();

  const listedTools = await client.request("tools/list");
  const names = listedTools.tools.map((tool) => tool.name);
  for (const name of [
    "propose_knowledge",
    "list_candidates",
    "confirm_candidate",
    "reject_candidate",
  ]) {
    assert.ok(names.includes(name), `MCP 缺少 ${name}`);
  }

  const proposed = await client.callTool("propose_knowledge", {
    cwd: fixture.projectRoot,
    ...candidateProposal(),
  });
  assert.equal(proposed.envelope.ok, true);
  assert.equal(proposed.envelope.data.action, "create-candidate");
  assert.equal(proposed.envelope.data.record.lifecycle, "candidate");

  const candidates = await client.callTool("list_candidates", {
    cwd: fixture.projectRoot,
  });
  assert.equal(candidates.envelope.ok, true);
  assert.deepEqual(
    candidates.envelope.data.map((record) => record.id),
    [proposed.envelope.data.record.id],
  );

  const confirmed = await client.callTool("confirm_candidate", {
    cwd: fixture.projectRoot,
    id: proposed.envelope.data.record.id,
  });
  assert.equal(confirmed.envelope.ok, true);
  assert.equal(confirmed.envelope.data.authority, "user-confirmed");
  assert.equal(confirmed.envelope.data.lifecycle, "active");

  const second = await client.callTool("propose_knowledge", {
    cwd: fixture.projectRoot,
    ...candidateProposal({
      title: "认证错误必须保留稳定错误码",
      content: "认证模块对外返回稳定错误码，不能泄漏底层异常。",
      eventType: "constraint",
    }),
  });
  const rejected = await client.callTool("reject_candidate", {
    cwd: fixture.projectRoot,
    id: second.envelope.data.record.id,
  });
  assert.equal(rejected.envelope.ok, true);
  assert.equal(rejected.envelope.data.lifecycle, "rejected");
});

test("CLI 与 MCP 使用相同候选 payload 和结果信封", async (t) => {
  const fixture = await createFixture(t);
  const proposed = await runCli(
    "propose-knowledge",
    fixture.projectRoot,
    fixture.env,
    candidateProposal(),
  );
  assert.equal(proposed.code, 0);
  assert.equal(proposed.envelope.ok, true);
  assert.equal(proposed.envelope.data.action, "create-candidate");

  const candidates = await runCli(
    "list-candidates",
    fixture.projectRoot,
    fixture.env,
  );
  assert.equal(candidates.code, 0);
  assert.equal(candidates.envelope.ok, true);
  assert.deepEqual(
    candidates.envelope.data.map((record) => record.id),
    [proposed.envelope.data.record.id],
  );
});
