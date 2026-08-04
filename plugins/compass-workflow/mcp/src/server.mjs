#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { PRODUCT_VERSION } from "../../core/constants.mjs";
import { MAINTENANCE_ACTIONS, MAINTENANCE_STATUSES } from "../../core/maintenance-candidates.mjs";
import { RELATION_TYPES } from "../../core/record-schema.mjs";
import { CompassService } from "../../core/service.mjs";
import { MAINTENANCE_TARGET_KINDS } from "../../core/validation.mjs";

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

const relationTypeSchema = {
  type: "string",
  enum: [...RELATION_TYPES],
};

const maintenanceTargetKindSchema = {
  type: "string",
  enum: [...MAINTENANCE_TARGET_KINDS],
};

const candidateTargetKindSchema = {
  type: "string",
  enum: ["experience", "baseline-fact", "relation", "scenario"],
};

const candidateEventTypeSchema = {
  type: "string",
  enum: [
    "user-correction",
    "decision",
    "constraint",
    "root-cause",
    "rejected-approach",
    "verified-fact",
    "verified-relation",
    "verified-scenario",
  ],
};

const candidateSourceSchema = {
  type: "object",
  properties: {
    type: {
      type: "string",
      enum: ["user-statement", "exploration", "code-change", "verification"],
    },
    reference: { type: "string", minLength: 1 },
  },
  required: ["type", "reference"],
  additionalProperties: false,
};

const candidateValueSchema = {
  type: "object",
  properties: {
    futureUseful: { type: "boolean" },
    hardToRecompute: { type: "boolean" },
    specific: { type: "boolean" },
    scoped: { type: "boolean" },
  },
  required: ["futureUseful", "hardToRecompute", "specific", "scoped"],
  additionalProperties: false,
};

const scenarioParticipantSchema = {
  type: "object",
  properties: { participantKey: { type: "string", minLength: 1 }, participantId: { type: "string", minLength: 1 }, type: { type: "string", enum: ["actor", "module", "external"] }, moduleId: { type: "string", minLength: 1 }, label: { type: "string", minLength: 1 } },
  required: ["type", "label"],
  additionalProperties: false,
};
const scenarioStepSchema = {
  type: "object",
  properties: { stepId: { type: "string", minLength: 1 }, position: { type: "integer", minimum: 1 }, fromParticipantKey: { type: "string", minLength: 1 }, toParticipantKey: { type: "string", minLength: 1 }, fromParticipantId: { type: "string", minLength: 1 }, toParticipantId: { type: "string", minLength: 1 }, messageType: { type: "string", enum: ["sync", "async", "response"] }, label: { type: "string", minLength: 1 }, relationId: { type: "string", minLength: 1 }, evidence: evidenceSchema },
  required: ["position", "messageType", "label"],
  additionalProperties: false,
};

const coverageUnknownSchema = {
  type: "object",
  properties: {
    content: { type: "string", minLength: 1 },
    modules: { type: "array", items: { type: "string", minLength: 1 } },
    paths: { type: "array", items: { type: "string", minLength: 1 } },
  },
  required: ["content"],
  additionalProperties: false,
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
    name: "configure_auto_learning",
    description: "按项目开启、关闭或查询受控的罗盘自动增量学习；可将非 Git 父工作区入口显式绑定到目标 Git 项目。",
    action: "configureAutoLearning",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      workspaceCwd: { type: "string", minLength: 1 },
      enabled: { type: "boolean" },
      mode: { type: "string", enum: ["trusted"] },
    }, ["cwd"]),
  },
  {
    name: "complete_auto_learning_cycle",
    description: "标记当前 Git 增量已经完成罗盘学习处理，供受控 Hook 收尾去重。",
    action: "completeAutoLearningCycle",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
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
      expectedRevision: { type: "integer", minimum: 1 },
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
      relationType: relationTypeSchema,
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
      expectedRevision: { type: "integer", minimum: 1 },
    }, ["cwd", "relationType", "from", "to"]),
  },
  {
    name: "get_behavior_view",
    description: "查看已确认场景的确定性 Mermaid 时序视图和步骤表。",
    action: "behaviorView",
    inputSchema: objectSchema({ cwd: { type: "string", minLength: 1 }, id: { type: "string", minLength: 1 } }, ["cwd", "id"]),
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
    name: "propose_knowledge",
    description: "提交罗盘激活期间发现的高价值事件；可靠认知自动沉淀，推断、证据不足和冲突进入例外审核。",
    action: "proposeKnowledge",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      targetKind: candidateTargetKindSchema,
      eventType: candidateEventTypeSchema,
      title: { type: "string", minLength: 1 },
      content: { type: "string", minLength: 1 },
      scope: scopeSchema,
      evidence: evidenceSchema,
      source: candidateSourceSchema,
      value: candidateValueSchema,
      relationType: relationTypeSchema,
      from: endpointSchema,
      to: endpointSchema,
      participants: { type: "array", minItems: 1, items: scenarioParticipantSchema },
      steps: { type: "array", minItems: 1, items: scenarioStepSchema },
    }, [
      "cwd",
      "targetKind",
      "eventType",
      "title",
      "content",
      "scope",
      "source",
      "value",
    ]),
  },
  {
    name: "list_candidates",
    description: "列出当前项目等待审核的候选认知。",
    action: "listCandidates",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
    }, ["cwd"]),
  },
  {
    name: "confirm_candidate",
    description: "确认候选；代码事实和关系仍必须通过证据验证。",
    action: "confirmCandidate",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      id: { type: "string", minLength: 1 },
    }, ["cwd", "id"]),
  },
  {
    name: "reject_candidate",
    description: "软拒绝候选，使其退出普通召回和地图。",
    action: "rejectCandidate",
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      id: { type: "string", minLength: 1 },
    }, ["cwd", "id"]),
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
    name: "update_coverage",
    description: "记录当前任务实际观察过的项目路径和仍待探查的未知区域。",
    action: "updateCoverage",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      observedPaths: { type: "array", items: { type: "string", minLength: 1 } },
      unknowns: { type: "array", items: coverageUnknownSchema },
      resolvedUnknownIds: { type: "array", items: { type: "string", minLength: 1 } },
    }, ["cwd"]),
  },
  {
    name: "upsert_project_module",
    description: "登记用户确认的模块边界，或在保持 moduleId 不变的情况下更新 key、显示名称和别名。",
    action: "upsertProjectModule",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      moduleId: { type: "string", minLength: 1 },
      key: { type: "string", minLength: 1 },
      label: { type: "string", minLength: 1 },
      aliases: { type: "array", items: { type: "string", minLength: 1 } },
    }, ["cwd", "key"]),
  },
  {
    name: "get_project_document",
    description: "生成或复用渐进式项目总览或模块认知页。",
    action: "projectDocument",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      module: { type: "string", minLength: 1 },
    }, ["cwd"]),
  },
  {
    name: "get_review_queue",
    description: "读取需要维护的正式项目认知复核队列。",
    action: "getReviewQueue",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      query: { type: "string" },
      module: { type: "string" },
      limit: { type: "integer", minimum: 1, maximum: 50 },
      cursor: { type: "string" },
    }, ["cwd"]),
  },
  {
    name: "propose_record_maintenance",
    description: "为正式事实或关系提出待用户确认的维护候选。",
    action: "proposeRecordMaintenance",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      targetKind: maintenanceTargetKindSchema,
      targetRecordId: { type: "string", minLength: 1 },
      action: { type: "string", enum: [...MAINTENANCE_ACTIONS] },
      baseRevision: { type: "integer", minimum: 1 },
      baseFingerprint: { type: "string", minLength: 1 },
      proposal: { type: "object" },
      reasoning: { type: "string", minLength: 1 },
      source: { type: "object" },
    }, [
      "cwd",
      "targetKind",
      "targetRecordId",
      "action",
      "baseRevision",
      "baseFingerprint",
      "proposal",
      "reasoning",
      "source",
    ]),
  },
  {
    name: "list_record_maintenance_candidates",
    description: "列出项目级维护候选，可按候选、目标和状态筛选。",
    action: "listRecordMaintenanceCandidates",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      id: { type: "string", minLength: 1 },
      targetRecordId: { type: "string", minLength: 1 },
      status: { type: "string", enum: [...MAINTENANCE_STATUSES] },
      limit: { type: "integer", minimum: 1, maximum: 50 },
      cursor: { type: "string" },
    }, ["cwd"]),
  },
  {
    name: "confirm_record_maintenance",
    description: "确认维护候选并写入新的正式记录版本。",
    action: "confirmRecordMaintenance",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      id: { type: "string", minLength: 1 },
    }, ["cwd", "id"]),
  },
  {
    name: "reject_record_maintenance",
    description: "拒绝维护候选，保留审计记录。",
    action: "rejectRecordMaintenance",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      id: { type: "string", minLength: 1 },
    }, ["cwd", "id"]),
  },
  {
    name: "get_record_history",
    description: "按记录类型读取当前正式认知的有界版本历史。",
    action: "recordHistory",
    coreValidation: true,
    inputSchema: objectSchema({
      cwd: { type: "string", minLength: 1 },
      targetKind: maintenanceTargetKindSchema,
      recordId: { type: "string", minLength: 1 },
      limit: { type: "integer", minimum: 1, maximum: 50 },
    }, ["cwd", "targetKind", "recordId"]),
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
  const typeMatches = types.some((type) => (
    type === actualType || (type === "integer" && Number.isInteger(value))
  ));
  if (schema.type && !typeMatches) {
    throw new Error(`${path} 的类型必须是 ${types.join(" 或 ")}。`);
  }

  if (schema.enum && !schema.enum.includes(value)) {
    throw new Error(`${path} 的值不在允许范围内。`);
  }

  if (actualType === "string" && schema.minLength && value.length < schema.minLength) {
    throw new Error(`${path} 不能为空。`);
  }

  if (typeof value === "number" && schema.minimum !== undefined && value < schema.minimum) {
    throw new Error(`${path} 不能小于 ${schema.minimum}。`);
  }

  if (typeof value === "number" && schema.maximum !== undefined && value > schema.maximum) {
    throw new Error(`${path} 不能大于 ${schema.maximum}。`);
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
  tools: tools.map(({ action: _action, coreValidation: _coreValidation, ...tool }) => tool),
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const tool = tools.find((item) => item.name === request.params.name);
  if (!tool) throw new Error(`未知工具：${request.params.name}`);
  const input = request.params.arguments || {};
  const result = await service.run(tool.action, tool.coreValidation ? input : validateInput(tool, input));
  return {
    content: [{ type: "text", text: JSON.stringify(result) }],
    isError: !result.ok,
  };
});

await server.connect(new StdioServerTransport());
