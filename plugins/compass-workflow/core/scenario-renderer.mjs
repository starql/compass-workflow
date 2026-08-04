import { lifecycleLabel, verificationLabel } from "./presentation.mjs";

function text(value) { return String(value || "").trim(); }
function escape(value) { return text(value).replace(/["\n\r;]/g, " ").replace(/-->/g, "—"); }
function ordered(record) {
  return [...(record?.steps || [])].sort((a, b) => Number(a.position) - Number(b.position) || text(a.stepId).localeCompare(text(b.stepId)));
}
function presentationParticipants(record, profile = {}) {
  const labels = new Map((profile?.modules || []).map((item) => [item.id, item.label]));
  return (record?.participants || []).map((item) => ({ ...item, label: item.type === "module" ? labels.get(item.moduleId) || item.label : item.label }));
}
export function scenarioMermaid(record, profile = {}) {
  const participants = new Map(presentationParticipants(record, profile).map((item) => [item.participantId, item]));
  const lines = ["sequenceDiagram", "  autonumber"];
  for (const item of [...participants.values()].sort((a, b) => text(a.participantId).localeCompare(text(b.participantId)))) {
    lines.push(`  ${item.type === "actor" ? "actor" : "participant"} ${item.participantId} as ${escape(item.label || item.participantId)}`);
  }
  for (const step of ordered(record)) {
    const arrow = step.messageType === "async" ? "-)" : step.messageType === "response" ? "-->>" : "->>";
    lines.push(`  ${step.fromParticipantId}${arrow}${step.toParticipantId}: ${escape(step.label)}`);
  }
  return lines.join("\n");
}
export function renderBehaviorView(record, profile = {}) {
  const steps = ordered(record);
  const lines = [
    `# ${text(record.title)}`,
    "",
    `状态：${lifecycleLabel(record.lifecycle)} · 版本 ${record.revision} · ${verificationLabel(record.verification?.status)}`,
    "",
    "```mermaid",
    scenarioMermaid(record, profile),
    "```",
    "",
    "## 步骤",
    "",
    "| 顺序 | 交互 | 证据 |",
    "| --- | --- | --- |",
    ...steps.map((step) => `| ${step.position} | ${escape(step.label)} | ${step.relationId ? "已确认关系" : (step.evidence || []).map((item) => item.path).join(", ") || "-"} |`),
    "",
    "## 技术证据索引",
    "",
    "| 步骤 | 关系记录号 | 直接证据路径 |",
    "| --- | --- | --- |",
    ...steps.map((step) => `| ${escape(step.label)} | ${step.relationId ? `\`${step.relationId}\`` : "-"} | ${(step.evidence || []).map((item) => item.path).join("<br>") || "-"} |`),
  ];
  return { markdown: lines.join("\n"), mermaid: scenarioMermaid(record, profile), steps, warnings: [] };
}
