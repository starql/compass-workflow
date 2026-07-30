#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { PRODUCT_VERSION } from "../../core/constants.mjs";
import { CompassService } from "../../core/service.mjs";

const endpointSchema = {
  type: "object",
  properties: {
    key: { type: "string" },
    label: { type: "string", minLength: 1 },
    module: { type: "string" },
    path: { type: "string" },
  },
  required: ["label"],
  additionalProperties: false,
};

const scopeSchema = {
  type: "object",
  properties: {
    modules: { type: "array", items: { type: "string" } },
    paths: { type: "array", items: { type: "string" } },
  },
  additionalProperties: false,
};

const evidenceSchema = {
  type: "array",
  items: {
    type: "object",
    properties: {
      path: { type: "string", minLength: 1 },
      line: { type: "number" },
      note: { type: "string" },
      fileHash: { type: "string" },
      gitCommit: { type: ["string", "null"] },
      dirty: { type: ["boolean", "null"] },
    },
    required: ["path"],
    additionalProperties: true,
  },
};

const tools = [
  {
    name: "resolve_project",
    description: "解析当前目录对应的稳定项目身份。",
    action: "resolveProject",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
    }, ["cwd"]),
  },
  {
    name: "get_project_brief",
    description: "召回与当前问题相关的项目事实、关系和经验。",
    action: "brief",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      query: { type: "string" },
    }, ["cwd"]),
  },
  {
    name: "remember",
    description: "保存用户明确确认的项目经验或约束。",
    action: "remember",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      title: { type: "string", minLength: 1 },
      content: { type: "string", minLength: 1 },
      scope: scopeSchema,
      reference: { type: "string" },
    }, ["cwd", "title", "content"]),
  },
  {
    name: "view_knowledge",
    description: "查询当前项目的事实、关系、经验和冲突。",
    action: "view",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      query: { type: "string" },
    }, ["cwd"]),
  },
  {
    name: "upsert_baseline_fact",
    description: "保存或更新一条有证据的项目事实。",
    action: "upsertBaseline",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      id: { type: "string" },
      title: { type: "string", minLength: 1 },
      content: { type: "string", minLength: 1 },
      scope: scopeSchema,
      authority: {
        type: "string",
        enum: ["ai-inferred", "evidence-supported", "user-confirmed"],
      },
      lifecycle: {
        type: "string",
        enum: ["candidate", "active", "needs-review", "superseded", "rejected"],
      },
      evidence: evidenceSchema,
      provenance: { type: "array", items: { type: "object" } },
    }, ["cwd", "title", "content"]),
  },
  {
    name: "upsert_relation",
    description: "保存或更新一条项目实体关系。",
    action: "upsertRelation",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      id: { type: "string" },
      title: { type: "string" },
      content: { type: "string" },
      relationType: {
        type: "string",
        enum: [
          "contains",
          "depends-on",
          "calls",
          "reads",
          "writes",
          "triggers",
          "transitions-to",
          "verifies",
          "explains",
        ],
      },
      from: endpointSchema,
      to: endpointSchema,
      scope: scopeSchema,
      authority: {
        type: "string",
        enum: ["ai-inferred", "evidence-supported", "user-confirmed"],
      },
      lifecycle: {
        type: "string",
        enum: ["candidate", "active", "needs-review", "superseded", "rejected"],
      },
      evidence: evidenceSchema,
      provenance: { type: "array", items: { type: "object" } },
    }, ["cwd", "relationType", "from", "to"]),
  },
  {
    name: "search_relations",
    description: "按关键词或模块查询项目关系。",
    action: "searchRelations",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      query: { type: "string" },
      module: { type: "string" },
    }, ["cwd"]),
  },
  {
    name: "review_stale",
    description: "检查证据变化并标记需要复查的事实与关系。",
    action: "reviewStale",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
    }, ["cwd"]),
  },
  {
    name: "get_project_map",
    description: "生成或复用带证据状态的项目或模块 Mermaid 地图。",
    action: "projectMap",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      module: { type: "string" },
    }, ["cwd"]),
  },
  {
    name: "doctor",
    description: "检查罗盘本地存储和当前项目状态。",
    action: "doctor",
    inputSchema: objectSchema({
      cwd: { type: "string" },
      repairLocks: { type: "boolean" },
    }),
  },
];

function objectSchema(properties, required = []) {
  return {
    type: "object",
    properties,
    required,
    additionalProperties: false,
  };
}

function validateInput(tool, input) {
  validateSchema(tool.inputSchema, input, tool.name);
  return input;
}

function validateSchema(schema, value, path) {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  const actualType = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  if (schema.type && !types.includes(actualType)) {
    throw new Error(`${path} 的类型必须是 ${types.join(" 或 ")}。`);
  }

  if (schema.enum && !schema.enum.includes(value)) {
    throw new Error(`${path} 的值不在允许范围内。`);
  }

  if (actualType === "string" && schema.minLength && value.length < schema.minLength) {
    throw new Error(`${path} 不能为空。`);
  }

  if (actualType === "array" && schema.items) {
    value.forEach((item, index) => validateSchema(schema.items, item, `${path}[${index}]`));
  }

  if (actualType === "object") {
    for (const name of schema.required || []) {
      if (value[name] === undefined || value[name] === null || value[name] === "") {
        throw new Error(`${path} 缺少参数：${name}`);
      }
    }
    for (const [name, item] of Object.entries(value)) {
      const propertySchema = schema.properties?.[name];
      if (!propertySchema && schema.additionalProperties === false) {
        throw new Error(`${path} 包含未知参数：${name}`);
      }
      if (propertySchema) validateSchema(propertySchema, item, `${path}.${name}`);
    }
  }
}

const service = new CompassService();
const server = new Server(
  { name: "compass-workflow", version: PRODUCT_VERSION },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: tools.map(({ action: _action, ...tool }) => tool),
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const tool = tools.find((item) => item.name === request.params.name);
  if (!tool) throw new Error(`未知工具：${request.params.name}`);
  const result = await service.run(tool.action, validateInput(tool, request.params.arguments || {}));
  return {
    content: [{ type: "text", text: JSON.stringify(result) }],
    isError: !result.ok,
  };
});

await server.connect(new StdioServerTransport());
