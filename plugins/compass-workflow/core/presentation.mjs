const RELATION_LABELS = {
  contains: "包含",
  "depends-on": "依赖",
  calls: "调用",
  reads: "读取",
  writes: "写入",
  triggers: "触发",
  "transitions-to": "转为",
  verifies: "验证",
  explains: "解释",
};

const MODULE_TERMS = {
  account: "账号",
  accounts: "账号",
  admin: "管理端",
  ai: "AI",
  amazon: "亚马逊",
  api: "API",
  app: "应用",
  backend: "后端",
  billing: "计费",
  catalog: "目录",
  client: "客户端",
  db: "数据库",
  export: "导出",
  frontend: "前端",
  gateway: "网关",
  auth: "认证",
  image: "图片",
  infrastructure: "基础设施",
  job: "任务",
  jobs: "任务",
  listing: "商品刊登",
  listings: "商品刊登",
  mail: "邮件",
  media: "媒体",
  order: "订单",
  orders: "订单",
  profile: "档案",
  profiles: "档案",
  research: "调研",
  seller: "卖家",
  source: "来源",
  sp: "SP",
  studio: "工作室",
  sync: "同步",
  task: "任务",
  tasks: "任务",
  watcher: "监听器",
};

function text(value) {
  return String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ");
}

function normalized(value) {
  return text(value).toLowerCase();
}

export function lifecycleLabel(value) {
  return {
    active: "当前",
    candidate: "待确认",
    "needs-review": "待复核",
    rejected: "已拒绝",
    superseded: "已退役",
  }[value] || text(value) || "未知";
}

export function authorityLabel(value) {
  return {
    "ai-inferred": "AI 推断",
    "evidence-supported": "证据支持",
    "user-confirmed": "用户确认",
  }[value] || text(value) || "未知";
}

export function verificationLabel(value) {
  return {
    verified: "已验证",
    stale: "证据已变化",
    unverified: "待验证",
    "not-applicable": "不适用",
  }[value] || text(value) || "未知";
}

export function recordKindLabel(record) {
  if (record?.kind === "relation" || record?.relationType) return "关系";
  return {
    "baseline-fact": "项目事实",
    experience: "经验",
    scenario: "行为场景",
  }[record?.kind] || "记录";
}

export function relationTypeLabel(value) {
  return RELATION_LABELS[value] || text(value) || "关联";
}

export function maintenanceActionLabel(value) {
  return {
    "refresh-evidence": "刷新证据",
    "revise-record": "修订内容",
    "retire-record": "退役记录",
  }[value] || text(value) || "维护";
}

export function humanizeModuleKey(value) {
  const source = text(value);
  if (!source) return "未命名模块";
  const parts = source.split(/[\/_.-]+/).filter(Boolean);
  if (!parts.length) return "未命名模块";
  return parts.map((part) => MODULE_TERMS[part.toLowerCase()] || part).join(" · ");
}

export function moduleDisplayLabel(module) {
  const key = text(module?.moduleKey || module?.key);
  const preferred = text(module?.displayLabel || module?.label);
  if (preferred && normalized(preferred) !== normalized(key)) return preferred;
  return humanizeModuleKey(key || preferred);
}

export function documentStem(value, fallback = "未命名") {
  const stem = text(value)
    .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[.\s-]+|[.\s-]+$/g, "")
    .slice(0, 80);
  return stem || fallback;
}
