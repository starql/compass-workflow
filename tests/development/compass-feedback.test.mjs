import assert from "node:assert/strict";
import test from "node:test";

import {
  extractConversation,
  extractThreadTurns,
  filterUnchangedThreads,
  listRecentThreads,
  parseArgs,
  parseDuration,
  readChangedThreads,
  redactSensitiveText,
  renderMarkdown,
  selectRelevantExcerpts,
} from "../../scripts/compass-feedback.mjs";

test("解析扫描时间和命令参数", () => {
  assert.equal(parseDuration("24h"), 86_400_000);
  assert.equal(parseDuration("1.5d"), 129_600_000);
  assert.throws(() => parseDuration("24"), /无效时间范围/);

  const options = parseArgs(["--since", "2d", "--max-threads=12", "--dry-run"]);
  assert.equal(options.sinceMs, 172_800_000);
  assert.equal(options.maxThreads, 12);
  assert.equal(options.dryRun, true);
  assert.equal(options.maxSnippets, 40);
  assert.equal(options.maxTotalChars, 40_000);
});

test("只提取用户和 Codex 文本，不包含工具过程", () => {
  const conversation = extractConversation({
    id: "thread-1",
    name: "测试任务",
    updatedAt: 1_785_700_000,
    source: { type: "appServer" },
    status: { type: "idle" },
    turns: [
      {
        id: "turn-1",
        items: [
          { type: "userMessage", content: [{ type: "text", text: "为什么罗盘没有触发？" }] },
          { type: "commandExecution", command: "printenv" },
          { type: "agentMessage", phase: "commentary", text: "我正在检查。" },
          { type: "agentMessage", phase: "final_answer", text: "原因是授权未生效。" },
        ],
      },
    ],
  });

  assert.match(conversation.conversation, /为什么罗盘没有触发/);
  assert.match(conversation.conversation, /原因是授权未生效/);
  assert.doesNotMatch(conversation.conversation, /printenv/);
  assert.deepEqual(conversation.turnIds, ["turn-1"]);
});

test("发送分析前遮盖常见敏感信息", () => {
  const result = redactSensitiveText([
    "api_key=abcdefghijklmnop",
    "token: secret-value-123",
    "sk-abcdefghijklmnop1234",
    "https://alice:password@example.com/path",
  ].join("\n"));

  assert.equal(result.redactions, 4);
  assert.doesNotMatch(result.text, /abcdefghijklmnop|secret-value|password@example/);
  assert.match(result.text, /已隐藏/);
});

test("第一阶段只枚举元数据，不读取任务正文", async () => {
  const now = 1_785_751_200_000;
  const recent = {
    id: "recent",
    updatedAt: Math.floor((now - 60_000) / 1000),
    source: "appServer",
    status: "idle",
  };
  const old = {
    id: "old",
    updatedAt: Math.floor((now - 2 * 86_400_000) / 1000),
    source: "appServer",
    status: "idle",
  };
  const calls = [];
  const client = {
    async request(method, params) {
      calls.push({ method, params });
      if (method === "thread/list") return { data: [recent, old], nextCursor: null };
      throw new Error("元数据阶段不应读取正文");
    },
  };

  const listing = await listRecentThreads(client, {
    sinceMs: 86_400_000,
    maxThreads: 10,
  }, now);

  assert.equal(listing.threads.length, 1);
  assert.equal(listing.threads[0].threadId, "recent");
  assert.deepEqual(calls.map((call) => call.method), ["thread/list"]);
});

test("第二阶段在本地读取所有变化任务，但不组装完整对话给模型", async () => {
  const readIds = [];
  const client = {
    async request(method, params) {
      assert.equal(method, "thread/read");
      readIds.push(params.threadId);
      return {
        thread: {
          id: params.threadId,
          updatedAt: 1_785_700_000,
          source: "appServer",
          status: "idle",
          turns: [{
            id: `turn-${params.threadId}`,
            items: [{ type: "userMessage", content: [{ type: "text", text: "罗盘体验反馈" }] }],
          }],
        },
      };
    },
  };

  const scan = await readChangedThreads(client, [
    { threadId: "changed-1", updatedAt: 1, updatedAtIso: "2026-08-03T00:00:00.000Z" },
    { threadId: "changed-2", updatedAt: 2, updatedAtIso: "2026-08-03T00:00:01.000Z" },
  ], { version: 3, threads: {} });

  assert.deepEqual(readIds, ["changed-1", "changed-2"]);
  assert.equal(scan.loadedThreads.length, 2);
  assert.equal(scan.loadedThreads.every((thread) => thread.changedIndexes.length === 1), true);
  assert.equal("conversations" in scan, false);
});

test("增量状态先按 updatedAt 跳过未变化任务", () => {
  const threads = [
    { threadId: "same", updatedAt: 10, title: "普通任务", preview: "实现页面" },
    { threadId: "changed", updatedAt: 20, title: "普通任务", preview: "实现页面" },
  ];
  const state = { version: 3, threads: { same: { updatedAt: 10 } } };
  assert.deepEqual(filterUnchangedThreads(threads, state).map((item) => item.threadId), ["changed"]);
});

test("turn 指纹只把新增或内容变化的 turn 标为增量", async () => {
  const thread = {
    id: "thread-1",
    updatedAt: 20,
    turns: [{
      id: "turn-1",
      items: [{ type: "userMessage", content: [{ type: "text", text: "普通开发问题" }] }],
    }],
  };
  const fingerprint = extractThreadTurns(thread).turns[0].fingerprint;
  const client = { async request() { return { thread }; } };
  const result = await readChangedThreads(client, [{
    threadId: "thread-1",
    updatedAt: 20,
    updatedAtIso: "2026-08-03T00:00:00.000Z",
  }], {
    version: 3,
    threads: { "thread-1": { updatedAt: 19, turns: { "turn-1": fingerprint } } },
  });

  assert.deepEqual(result.loadedThreads[0].changedIndexes, []);
});

test("任务后半段才出现罗盘问题时仍能提取该 turn 和相邻上下文", async () => {
  const turns = [
    { turnId: "turn-1", text: "[用户] 实现商品页面", userText: "实现商品页面", searchableText: "实现商品页面" },
    { turnId: "turn-2", text: "[用户] 为什么新对话没有应用之前确认的知识？", userText: "为什么新对话没有应用之前确认的知识？", searchableText: "为什么新对话没有应用之前确认的知识？" },
    { turnId: "turn-3", text: "[Codex] 我会检查原因", userText: "", searchableText: "我会检查原因" },
  ];
  const result = await selectRelevantExcerpts({
    loadedThreads: [{
      threadId: "thread-1",
      title: "实现商品页面",
      updatedAtIso: "2026-08-03T00:00:00.000Z",
      source: "vscode",
      status: "idle",
      turns,
      changedIndexes: [1],
    }],
    totalRedactions: 0,
  }, {
    fullScan: false,
    maxSnippets: 10,
    maxCharsPerThread: 10_000,
    maxTotalChars: 20_000,
  });

  assert.equal(result.classifierCards, 0);
  assert.equal(result.selectedSnippets, 1);
  assert.match(result.conversations[0].conversation, /实现商品页面/);
  assert.match(result.conversations[0].conversation, /为什么新对话没有应用/);
  assert.match(result.conversations[0].conversation, /我会检查原因/);
});

test("Markdown 报告不包含原始对话字段", () => {
  const markdown = renderMarkdown({
    scan: {
      generatedAt: "2026-08-03T00:00:00.000Z",
      since: "2026-08-02T00:00:00.000Z",
      until: "2026-08-03T00:00:00.000Z",
      listedThreads: 1,
      pendingThreads: 1,
      locallyReadThreads: 1,
      changedTurns: 1,
      classifierCards: 0,
      selectedSnippets: 1,
      analyzedThreads: 1,
      relatedThreads: 1,
      truncatedThreads: 0,
      redactions: 0,
    },
    summary: "发现一个确认体验问题。",
    relatedThreads: [{ threadId: "thread-1", reason: "涉及罗盘确认" }],
    findings: [],
    patterns: [],
  });

  assert.match(markdown, /发现一个确认体验问题/);
  assert.match(markdown, /thread-1/);
  assert.doesNotMatch(markdown, /conversation/);
});
