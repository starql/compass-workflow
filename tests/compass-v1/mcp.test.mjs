import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import test from "node:test";
import {
  baselineInput,
  createFixture,
  pluginRoot,
  relationInput,
} from "./helpers.mjs";

const legacyTools = [
  "confirm_candidate",
  "doctor",
  "get_project_brief",
  "get_project_map",
  "list_candidates",
  "propose_knowledge",
  "reject_candidate",
  "remember",
  "resolve_project",
  "review_stale",
  "search_relations",
  "upsert_baseline_fact",
  "upsert_relation",
  "view_knowledge",
];

class McpStdioClient {
  constructor({ cwd, env }) {
    const bundlePath = join(pluginRoot, "mcp", "dist", "server.mjs");
    this.child = spawn(process.execPath, [bundlePath], {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = "";
    this.stderr = "";

    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => this.handleStdout(chunk));
    this.child.stderr.setEncoding("utf8");
    this.child.stderr.on("data", (chunk) => {
      this.stderr += chunk;
    });
    this.child.on("exit", (code, signal) => {
      for (const { reject, timer } of this.pending.values()) {
        clearTimeout(timer);
        reject(
          new Error(
            `MCP 服务提前退出（code=${code}, signal=${signal}）：${this.stderr}`,
          ),
        );
      }
      this.pending.clear();
    });
  }

  handleStdout(chunk) {
    this.buffer += chunk;
    while (this.buffer.includes("\n")) {
      const newline = this.buffer.indexOf("\n");
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;

      let message;
      try {
        message = JSON.parse(line);
      } catch (error) {
        for (const { reject, timer } of this.pending.values()) {
          clearTimeout(timer);
          reject(new Error(`MCP stdout 包含非 JSON 行：${line}`, { cause: error }));
        }
        this.pending.clear();
        continue;
      }

      const pending = this.pending.get(message.id);
      if (!pending) continue;
      clearTimeout(pending.timer);
      this.pending.delete(message.id);
      if (message.error) {
        pending.reject(
          new Error(`MCP 请求失败：${JSON.stringify(message.error)}`),
        );
      } else {
        pending.resolve(message.result);
      }
    }
  }

  request(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`等待 MCP ${method} 响应超时：${this.stderr}`));
      }, 5_000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(
        `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`,
      );
    });
  }

  notify(method, params = {}) {
    this.child.stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`,
    );
  }

  async initialize() {
    const result = await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: {
        name: "compass-contract-test",
        version: "1.0.0",
      },
    });
    this.notify("notifications/initialized");
    return result;
  }

  async callTool(name, args) {
    const result = await this.request("tools/call", {
      name,
      arguments: args,
    });
    const text = result.content?.find((item) => item.type === "text")?.text;
    assert.equal(typeof text, "string", `${name} 应返回文本内容`);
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

test("MCP 暴露最小工具集并可走通保存关系到生成地图", async (t) => {
  const fixture = await createFixture(t);
  const client = new McpStdioClient({
    cwd: fixture.projectRoot,
    env: fixture.env,
  });
  t.after(() => client.close());

  const initialization = await client.initialize();
  assert.equal(typeof initialization.serverInfo?.name, "string");

  const listed = await client.request("tools/list");
  const toolNames = listed.tools.map((tool) => tool.name);
  for (const name of legacyTools) assert.ok(toolNames.includes(name), `MCP 缺少旧工具 ${name}`);
  for (const name of ["update_coverage", "upsert_project_module", "get_project_document"]) {
    assert.ok(toolNames.includes(name), `MCP 缺少 1.2 工具 ${name}`);
  }

  const resolved = await client.callTool("resolve_project", {
    cwd: fixture.projectRoot,
  });
  assert.equal(resolved.transport.isError, false);
  assert.equal(resolved.envelope.ok, true);
  assert.match(resolved.envelope.data.projectId, /^prj_[a-f0-9]{20}$/);

  const baseline = await client.callTool("upsert_baseline_fact", {
    cwd: fixture.projectRoot,
    ...baselineInput(),
  });
  assert.equal(baseline.envelope.ok, true);
  assert.equal(baseline.envelope.data.kind, "baseline-fact");

  const relation = await client.callTool("upsert_relation", {
    cwd: fixture.projectRoot,
    ...relationInput(),
  });
  assert.equal(relation.envelope.ok, true);
  assert.equal(relation.envelope.data.kind, "relation");

  const map = await client.callTool("get_project_map", {
    cwd: fixture.projectRoot,
    module: "auth",
  });
  assert.equal(map.envelope.ok, true);
  assert.match(map.envelope.data.markdown, /flowchart LR/);
  assert.ok(map.envelope.data.markdown.includes(relation.envelope.data.id));

  const coverage = await client.callTool("update_coverage", {
    cwd: fixture.projectRoot,
    observedPaths: ["src"],
  });
  assert.equal(coverage.envelope.ok, true);

  const document = await client.callTool("get_project_document", {
    cwd: fixture.projectRoot,
    module: "auth",
  });
  assert.equal(document.envelope.ok, true);
  assert.match(document.envelope.data.markdown, /模块认知/);

  const invalid = await client.callTool("update_coverage", {
    cwd: fixture.projectRoot,
    observedPaths: "src",
  });
  assert.equal(invalid.envelope.ok, false);
  assert.equal(invalid.envelope.error.code, "invalid_input");
});
