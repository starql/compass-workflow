#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";

const args = process.argv.slice(2);

function usage() {
  console.error(`Usage: node scripts/codex-thread-export.mjs [options] <thread-id...>

read-only source access: reads local Codex thread history and writes only to the chosen export directory. It does not modify Codex threads or project files.

Options:
  --codex-home <path>  Codex home directory. Defaults to $CODEX_HOME or ~/.codex.
  --out <path>         Output directory. Defaults to exports/codex-threads/<timestamp>.
  --ids-file <path>    Read thread ids from a whitespace/newline separated file.
  --include-system     Include system/developer messages in markdown.
  --analyze-compass    Write compass-usage-analysis.md for Compass usage and noise review.
`);
}

function readOption(name) {
  const index = args.indexOf(name);
  if (index === -1) return null;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    console.error(`${name} requires a value`);
    process.exit(1);
  }
  args.splice(index, 2);
  return value;
}

const codexHome = resolve(readOption("--codex-home") || process.env.CODEX_HOME || join(homedir(), ".codex"));
const outDir = resolve(readOption("--out") || join(process.cwd(), "exports", "codex-threads", timestampSlug(new Date())));
const idsFile = readOption("--ids-file");
const includeSystem = consumeFlag("--include-system");
const analyzeCompass = consumeFlag("--analyze-compass");

if (args.includes("--help") || args.includes("-h")) {
  usage();
  process.exit(0);
}

const ids = [...args];
if (idsFile) {
  ids.push(...readFileSync(resolve(idsFile), "utf8").split(/\s+/).filter(Boolean));
}
const uniqueIds = [...new Set(ids.filter(Boolean))];

if (!uniqueIds.length) {
  usage();
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });

const threads = loadThreadMetadata(uniqueIds);
const exports = [];
const records = [];

for (const id of uniqueIds) {
  const metadata = threads.get(id) || { id, title: "", cwd: "", rollout_path: "" };
  const rolloutPath = findRolloutPath(id, metadata.rollout_path);
  if (!rolloutPath) {
    exports.push({ id, ok: false, error: "rollout JSONL not found" });
    continue;
  }

  const raw = readFileSync(rolloutPath, "utf8");
  const events = parseJsonl(raw);
  const messages = extractMessages(events, { includeSystem });
  const record = {
    id,
    title: metadata.title || inferTitle(messages) || id,
    cwd: metadata.cwd || inferCwd(events),
    createdAt: metadata.created_at || null,
    updatedAt: metadata.updated_at || null,
    rolloutPath,
    eventCount: events.length,
    messageCount: messages.length,
    messages,
    events,
  };

  writeFileSync(join(outDir, `${id}.jsonl`), raw);
  writeFileSync(join(outDir, `${id}.json`), `${JSON.stringify(record, null, 2)}\n`);
  writeFileSync(join(outDir, `${id}.md`), renderMarkdown(record));
  records.push(record);
  exports.push({
    id,
    ok: true,
    title: record.title,
    cwd: record.cwd,
    rolloutPath,
    files: [`${id}.jsonl`, `${id}.json`, `${id}.md`],
    eventCount: record.eventCount,
    messageCount: record.messageCount,
  });
}

writeFileSync(
  join(outDir, "index.json"),
  `${JSON.stringify({ generatedAt: new Date().toISOString(), codexHome, outDir, threads: exports }, null, 2)}\n`,
);
writeFileSync(join(outDir, "summary.md"), renderSummary(exports));
if (analyzeCompass) {
  writeFileSync(join(outDir, "compass-usage-analysis.md"), renderCompassAnalysis(records, exports));
}

const okCount = exports.filter((item) => item.ok).length;
const failedCount = exports.length - okCount;
console.log(`Exported ${okCount}/${exports.length} thread(s) to ${outDir}`);
if (failedCount) process.exitCode = 2;

function consumeFlag(name) {
  const index = args.indexOf(name);
  if (index === -1) return false;
  args.splice(index, 1);
  return true;
}

function timestampSlug(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z").replace(/[:]/g, "").replace("T", "-");
}

function loadThreadMetadata(idsToLoad) {
  const dbPath = join(codexHome, "sqlite", "state_5.sqlite");
  const byId = new Map();
  if (!existsSync(dbPath)) return byId;
  const quotedIds = idsToLoad.map((id) => `'${escapeSql(id)}'`).join(",");
  const sql = `select id, rollout_path, title, cwd, created_at, updated_at, preview from threads where id in (${quotedIds});`;
  try {
    const output = execFileSync("sqlite3", ["-json", dbPath, sql], { encoding: "utf8" }).trim();
    if (!output) return byId;
    for (const row of JSON.parse(output)) {
      byId.set(row.id, row);
    }
  } catch (error) {
    console.error(`warning: unable to read Codex thread database: ${error.message}`);
  }
  return byId;
}

function findRolloutPath(id, preferredPath) {
  if (preferredPath && existsSync(preferredPath)) return preferredPath;
  const candidates = [];
  collectMatchingFiles(join(codexHome, "sessions"), id, candidates);
  collectMatchingFiles(join(codexHome, "archived_sessions"), id, candidates);
  return candidates[0] || null;
}

function collectMatchingFiles(root, id, output) {
  if (!existsSync(root)) return;
  let entries;
  try {
    entries = execFileSync("find", [root, "-type", "f", "-name", `*${id}*.jsonl`], { encoding: "utf8" });
  } catch {
    return;
  }
  output.push(...entries.split("\n").filter(Boolean));
}

function parseJsonl(raw) {
  return raw.split("\n").filter(Boolean).map((line, index) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      return { type: "parse_error", line: index + 1, error: error.message, raw: line };
    }
  });
}

function extractMessages(events, options) {
  const messages = [];
  for (const event of events) {
    const payload = event.payload || {};
    if (event.type === "response_item") {
      if (payload.type === "message") {
        const role = payload.role || "message";
        if (!options.includeSystem && (role === "system" || role === "developer")) continue;
        messages.push({
          timestamp: event.timestamp || null,
          role,
          kind: "message",
          text: contentToText(payload.content),
        });
      } else if (payload.type === "function_call") {
        messages.push({
          timestamp: event.timestamp || null,
          role: "tool_call",
          kind: payload.name || "function_call",
          text: truncate(payload.arguments || "", 4000),
        });
      } else if (payload.type === "function_call_output") {
        messages.push({
          timestamp: event.timestamp || null,
          role: "tool_output",
          kind: "function_call_output",
          text: truncate(payload.output || "", 4000),
        });
      }
      continue;
    }
    if (event.type === "user_message" || event.type === "agent_message") {
      messages.push({
        timestamp: event.timestamp || null,
        role: event.type === "user_message" ? "user" : "assistant",
        kind: event.type,
        text: payload.text || payload.message || "",
      });
      continue;
    }
    if (event.type === "event_msg") {
      const message = payload.message || payload.text || payload.msg;
      if (message) {
        messages.push({
          timestamp: event.timestamp || null,
          role: payload.role || "event",
          kind: payload.type || "event_msg",
          text: truncate(String(message), 4000),
        });
      }
    }
  }
  return messages.filter((message) => message.text);
}

function contentToText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => {
    if (typeof part === "string") return part;
    return part.text || part.content || part.input_text || "";
  }).filter(Boolean).join("\n\n");
}

function inferTitle(messages) {
  const firstUser = messages.find((message) => message.role === "user");
  if (!firstUser) return "";
  return firstUser.text.split("\n").find((line) => line.trim())?.slice(0, 80) || "";
}

function inferCwd(events) {
  for (const event of events) {
    if (event.type === "session_meta" && event.payload?.cwd) return event.payload.cwd;
  }
  return "";
}

function renderMarkdown(record) {
  const lines = [
    `# ${record.title || record.id}`,
    "",
    `- Thread: \`${record.id}\``,
    record.cwd ? `- CWD: \`${record.cwd}\`` : null,
    `- Events: ${record.eventCount}`,
    `- Extracted messages: ${record.messageCount}`,
    `- Rollout: \`${record.rolloutPath}\``,
    "",
    "## Conversation",
    "",
  ].filter(Boolean);

  for (const message of record.messages) {
    lines.push(`### ${message.role}${message.kind && message.kind !== "message" ? ` / ${message.kind}` : ""}`);
    if (message.timestamp) lines.push(`_${message.timestamp}_`);
    lines.push("");
    lines.push(message.text || "(empty)");
    lines.push("");
  }
  return `${lines.join("\n")}\n`;
}

function renderSummary(items) {
  const lines = [
    "# Codex Thread Export",
    "",
    `Generated at: ${new Date().toISOString()}`,
    "",
    "| Thread | Status | Title | CWD | Events | Messages |",
    "|---|---|---|---|---:|---:|",
  ];
  for (const item of items) {
    lines.push(`| \`${item.id}\` | ${item.ok ? "ok" : item.error} | ${escapeMarkdown(truncateInline(item.title || "", 80))} | ${escapeMarkdown(item.cwd || "")} | ${item.eventCount || 0} | ${item.messageCount || 0} |`);
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function renderCompassAnalysis(records, items) {
  const totals = {
    threads: records.length,
    messages: records.reduce((sum, record) => sum + record.messageCount, 0),
    compassMentions: 0,
    baselineMentions: 0,
    cutMentions: 0,
    syncMentions: 0,
    hookMentions: 0,
  };
  const rows = [];
  const suggestions = new Set();

  for (const record of records) {
    const text = record.messages.map((message) => message.text).join("\n");
    const metrics = {
      compass: countMatches(text, /罗盘|compass/gi),
      baseline: countMatches(text, /基线|baseline/gi),
      cut: countMatches(text, /切片|cut/gi),
      sync: countMatches(text, /同步|sync/gi),
      hook: countMatches(text, /罗盘提醒|hook_prompt|baseline-guard|drift|漂移/gi),
    };
    totals.compassMentions += metrics.compass;
    totals.baselineMentions += metrics.baseline;
    totals.cutMentions += metrics.cut;
    totals.syncMentions += metrics.sync;
    totals.hookMentions += metrics.hook;
    rows.push({ record, metrics });

    if (metrics.hook > 0) suggestions.add("baseline guard 需要分级降噪：小 bug、小样式、测试补充不应推动立即同步。");
    if (metrics.sync > metrics.cut && metrics.sync > 2) suggestions.add("同步动作要从“源码变更”改为“改变基线断言”触发，避免小改也进入重流程。");
    if (/AGENTS\.md[\s\S]*改动落地后，必须/.test(text)) suggestions.add("已初始化项目需要升级 AGENTS.md / CLAUDE.md，否则旧硬规则会覆盖插件新策略。");
    if (/调研|开源|是否可行|分析/.test(record.title) && metrics.baseline > 0) suggestions.add("调研/讨论场景应使用只读基线引用模式，不默认创建 cut 或 sync。");
  }

  if (!suggestions.size) suggestions.add("未发现明显罗盘噪音；继续保持复杂改动走 cut/sync，小改直接处理。");

  const lines = [
    "# 罗盘实际使用情况分析",
    "",
    `分析线程数：${totals.threads}`,
    `抽取消息数：${totals.messages}`,
    "",
    "## 指标概览",
    "",
    `- 罗盘/compass 提及：${totals.compassMentions}`,
    `- 基线/baseline 提及：${totals.baselineMentions}`,
    `- 切片/cut 提及：${totals.cutMentions}`,
    `- 同步/sync 提及：${totals.syncMentions}`,
    `- hook 提醒/漂移提及：${totals.hookMentions}`,
    "",
    "## 线程明细",
    "",
    "| Thread | Title | Compass | Baseline | Cut | Sync | Hook 提醒 |",
    "|---|---|---:|---:|---:|---:|---:|",
  ];
  for (const { record, metrics } of rows) {
    lines.push(`| \`${record.id}\` | ${escapeMarkdown(truncateInline(record.title, 64))} | ${metrics.compass} | ${metrics.baseline} | ${metrics.cut} | ${metrics.sync} | ${metrics.hook} |`);
  }
  lines.push("", "## 优化建议", "");
  for (const suggestion of suggestions) lines.push(`- ${suggestion}`);
  lines.push("");
  lines.push("## 原始导出");
  lines.push("");
  for (const item of items.filter((entry) => entry.ok)) {
    lines.push(`- \`${item.id}.jsonl\` / \`${item.id}.json\` / \`${item.id}.md\``);
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function truncate(value, max) {
  const text = String(value);
  return text.length > max ? `${text.slice(0, max)}\n...[truncated]` : text;
}

function countMatches(value, pattern) {
  return (String(value).match(pattern) || []).length;
}

function escapeSql(value) {
  return String(value).replaceAll("'", "''");
}

function escapeMarkdown(value) {
  return String(value).replaceAll("|", "\\|").replace(/\s+/g, " ").trim();
}

function truncateInline(value, max) {
  const text = String(value).replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}...` : text;
}
