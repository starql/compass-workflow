import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import test from "node:test";
import { createFixture, pluginRoot } from "../compass-v1/helpers.mjs";

class McpClient {
  constructor({ cwd, env }) {
    this.child = spawn(process.execPath, [join(pluginRoot, "mcp", "dist", "server.mjs")], {
      cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.id = 1;
    this.pending = new Map();
    this.buffer = "";
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (chunk) => this.receive(chunk));
  }

  receive(chunk) {
    this.buffer += chunk;
    while (this.buffer.includes("\n")) {
      const line = this.buffer.slice(0, this.buffer.indexOf("\n")).trim();
      this.buffer = this.buffer.slice(this.buffer.indexOf("\n") + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      const pending = this.pending.get(message.id);
      if (!pending) continue;
      this.pending.delete(message.id);
      message.error ? pending.reject(new Error(JSON.stringify(message.error))) : pending.resolve(message.result);
    }
  }

  request(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`MCP ${method} 超时`)), 5_000);
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (error) => { clearTimeout(timer); reject(error); },
      });
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  async initialize() {
    await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "compass-v1.3-mcp-test", version: "1.3.0" },
    });
    this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
  }

  async close() {
    this.child.stdin.end();
    this.child.kill("SIGTERM");
  }
}

test("MCP 暴露六个维护工具和 expectedRevision schema", async (t) => {
  const fixture = await createFixture(t);
  const client = new McpClient({ cwd: fixture.projectRoot, env: fixture.env });
  t.after(() => client.close());
  await client.initialize();

  const result = await client.request("tools/list");
  const byName = new Map(result.tools.map((tool) => [tool.name, tool]));
  for (const name of [
    "get_review_queue",
    "propose_record_maintenance",
    "list_record_maintenance_candidates",
    "confirm_record_maintenance",
    "reject_record_maintenance",
    "get_record_history",
  ]) {
    assert.ok(byName.has(name), `缺少 MCP 工具：${name}`);
  }
  assert.equal(byName.get("upsert_baseline_fact").inputSchema.properties.expectedRevision.type, "integer");
  assert.equal(byName.get("upsert_relation").inputSchema.properties.expectedRevision.type, "integer");
  assert.deepEqual(
    byName.get("propose_record_maintenance").inputSchema.properties.action.enum.sort(),
    ["refresh-evidence", "retire-record", "revise-record"],
  );
});
