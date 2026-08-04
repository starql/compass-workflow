#!/usr/bin/env node
import { CompassService } from "../core/service.mjs";

async function readInput() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  try {
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function write(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function contextMessage(status) {
  const paths = status.snapshot?.changedPaths?.slice(0, 20) || [];
  const pathText = paths.length ? `当前待处理增量涉及：${paths.join("、")}。` : "当前工作区没有文件增量，也要留意用户明确表达的稳定决定、约束和纠正。";
  return [
    "用户已经为当前项目持久授权罗盘自动学习，本任务视为已激活罗盘，不需要用户再次说‘罗盘’。",
    `罗盘自动学习目标项目根目录：${status.root}。所有罗盘工具都必须使用这个绝对 cwd，即使当前任务从其父工作区启动。`,
    "在完成当前任务的正常探查、修改和验证过程中，现场识别未来可复用且范围明确的高价值认知；可靠内容调用 propose_knowledge 自动沉淀，推断、冲突或证据不足的内容进入例外审核。",
    "若改动可能影响已有正式认知，按罗盘维护规则检查失效和复核队列，不得直接静默覆盖含糊结论。不要为了学习扩大扫描，不保存完整对话或工具日志。",
    pathText,
    "最终答复前调用 complete_auto_learning_cycle 标记本轮增量已处理；即使没有产生新知识也要调用。自动学习失败必须失败开放，不阻塞当前开发任务。",
  ].join("\n");
}

function stopReason(result) {
  const paths = result.snapshot.changedPaths.slice(0, 30);
  return [
    "执行一次有界的罗盘自动学习收尾；这是本回合唯一一次 Stop 续跑，不得再次要求继续。",
    `罗盘自动学习目标项目根目录：${result.project.root}。所有罗盘工具都使用这个绝对 cwd。`,
    paths.length ? `只检查本次增量路径：${paths.join("、")}。` : "只检查当前任务已经形成的结论，不扩大仓库扫描。",
    "沉淀可靠的新知识；对受影响的已有正式认知执行失效检查，含糊或冲突内容进入复核，不静默覆盖。",
    "完成后调用 complete_auto_learning_cycle，然后正常结束；没有高价值知识时也只标记周期完成。",
  ].join("\n");
}

try {
  const input = await readInput();
  const cwd = input.cwd || process.cwd();
  const service = new CompassService();
  if (input.hook_event_name === "UserPromptSubmit") {
    const status = await service.peekAutoLearningStatus({ cwd });
    if (!status.enabled) write({});
    else write({
      hookSpecificOutput: {
        hookEventName: "UserPromptSubmit",
        additionalContext: contextMessage(status),
      },
    });
  } else if (input.hook_event_name === "Stop") {
    const result = await service.prepareAutoLearningStop({
      cwd,
      turnId: input.turn_id || input.session_id || null,
      stopHookActive: input.stop_hook_active === true,
    });
    write(result.shouldContinue ? { decision: "block", reason: stopReason(result) } : {});
  } else {
    write({});
  }
} catch {
  write({});
}
