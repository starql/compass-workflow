# Compass 1.0 MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 发布一个破坏性 1.0 大版本，用“罗盘 / 记住 / 查看”替换旧工作流，并形成 `~/.compass/` 项目认知跨任务保存、召回和治理闭环。

**Architecture:** 一个用户可见的编排 Skill 负责意图判断；共享的零运行时依赖核心负责项目身份、JSON 权威存储、基线、经验、冲突、召回和迁移；CLI 与本地 MCP 都是核心的薄适配层。MCP 使用官方 SDK 构建为单文件分发产物，目标项目默认只读且不写入任何罗盘文件。

**Tech Stack:** Node.js ESM、`node:test`、`@modelcontextprotocol/sdk@1.29.0`、`esbuild@0.28.1`、JSON/Markdown、Codex Skill 与 bundled MCP server。

---

## 0. 实施约束

### 0.1 破坏性升级

- 目标版本固定为 `1.0.0`。
- 1.0 不提供旧模式开关，不继续路由“开工、收工、目标、切片、同步、审计”。
- 发现旧布局但尚未迁移时，罗盘工具返回 `migration_required`；除 `doctor`、迁移预览、迁移执行和导出外，不执行 1.0 读写。
- 迁移不删除、不改写目标项目中的旧文件。
- 旧基线按章节导入为 `candidate`，不能直接成为正式当前事实。
- 旧目标、切片和计划只进入迁移报告，不进入 1.0 运行时。

### 0.2 数据与接口变更

这是一次持久化格式、公共交互和插件组件结构的整体变更：

- 权威数据从目标仓库中的 `docs/compass/` 迁到 `~/.compass/`。
- 新增本地 MCP server 和 `.mcp.json`。
- 新增两个构建期依赖；打包后的 MCP 运行时不依赖用户安装 npm 包。
- 旧 Skill、references 和脚本直接退出分发。
- 根 `package.json` 继续是版本号唯一来源。

实现时不得通过兼容分支把旧工作流带回 1.0。

### 0.3 失败开放与隐私

- 罗盘失败只能影响罗盘能力，不能阻塞 Codex 普通开发。
- 不注册自动 Stop hook 或其他自动生命周期 hook。
- 不读取、不创建、不修改目标项目的 `AGENTS.md`、`CLAUDE.md`。
- 不保存完整对话和普通工具日志。
- 不保存疑似密钥、令牌、私钥、Cookie 或认证头。
- 所有测试通过 `COMPASS_HOME` 注入临时目录，禁止碰真实 `~/.compass/`。

### 0.4 提交边界

本计划中的 commit 是可选检查点。仓库规则要求未经用户明确授权不自动提交；实施时若没有授权，跳过所有 commit 命令，但保留对应验证步骤。

## 1. 目标文件结构

```text
plugins/compass-workflow/
├── .codex-plugin/plugin.json
├── .claude-plugin/plugin.json
├── .mcp.json
├── core/
│   ├── constants.mjs
│   ├── errors.mjs
│   ├── paths.mjs
│   ├── atomic-store.mjs
│   ├── project-identity.mjs
│   ├── record-schema.mjs
│   ├── privacy.mjs
│   ├── memories.mjs
│   ├── baseline.mjs
│   ├── recall.mjs
│   ├── migration.mjs
│   └── service.mjs
├── mcp/
│   ├── src/server.mjs
│   └── dist/server.mjs
├── scripts/
│   ├── compass-cli.mjs
│   ├── compass-doctor.mjs
│   ├── compass-export.mjs
│   └── compass-migrate-v1.mjs
└── skills/compass-workflow/
    ├── SKILL.md
    └── references/
        ├── baseline-probing.md
        ├── memory-policy.md
        ├── privacy-policy.md
        └── migration.md

tests/compass-v1/
├── helpers.mjs
├── atomic-store.test.mjs
├── project-identity.test.mjs
├── memory-lifecycle.test.mjs
├── privacy.test.mjs
├── baseline-recall.test.mjs
├── migration.test.mjs
├── cli.test.mjs
├── mcp.test.mjs
└── bundle-contract.test.mjs

docs/research/
└── compass-v1-source-audit.md

THIRD_PARTY_NOTICES.md
```

## 2. 固定数据契约

### 2.1 项目注册表

`~/.compass/registry.json`：

```json
{
  "schemaVersion": 1,
  "projects": {
    "prj_abcd1234": {
      "projectId": "prj_abcd1234",
      "displayName": "compass-workflow",
      "identity": {
        "kind": "git-remote",
        "fingerprint": "sha256:..."
      },
      "knownRoots": ["/path/to/project"],
      "createdAt": "2026-07-27T00:00:00.000Z",
      "updatedAt": "2026-07-27T00:00:00.000Z"
    }
  }
}
```

### 2.2 项目画像

`~/.compass/projects/<project-id>/profile.json`：

```json
{
  "schemaVersion": 1,
  "projectId": "prj_abcd1234",
  "displayName": "compass-workflow",
  "summary": "",
  "modules": [],
  "coverage": {
    "status": "partial",
    "paths": [],
    "unknowns": []
  },
  "createdAt": "2026-07-27T00:00:00.000Z",
  "updatedAt": "2026-07-27T00:00:00.000Z"
}
```

### 2.3 统一认知记录

基线与经验使用同一信封，分别写入 `baseline/<id>.json` 与 `memories/<id>.json`：

```json
{
  "schemaVersion": 1,
  "id": "mem_abcd1234",
  "projectId": "prj_abcd1234",
  "kind": "experience",
  "title": "禁止自动 Stop hook",
  "content": "本项目不注册自动 Stop hook。",
  "scope": {
    "modules": ["plugin-runtime"],
    "paths": []
  },
  "authority": "user-confirmed",
  "lifecycle": "active",
  "evidence": [],
  "provenance": [
    {
      "type": "user-statement",
      "reference": "current-task",
      "capturedAt": "2026-07-27T00:00:00.000Z"
    }
  ],
  "verification": {
    "status": "not-applicable",
    "verifiedAt": null,
    "gitCommit": null,
    "dirty": null
  },
  "sensitivity": "normal",
  "revision": 1,
  "supersedes": [],
  "createdAt": "2026-07-27T00:00:00.000Z",
  "updatedAt": "2026-07-27T00:00:00.000Z"
}
```

固定枚举：

```js
authority = ["ai-inferred", "evidence-supported", "user-confirmed"]
lifecycle = ["candidate", "active", "needs-review", "superseded", "rejected"]
kind = ["baseline-fact", "experience"]
```

不在 MVP 中加入任意扩展字段。新增字段必须先升级 `schemaVersion` 或保持向后兼容。

### 2.4 服务返回信封

CLI 和 MCP 共享：

```json
{
  "ok": true,
  "data": {},
  "warnings": [],
  "meta": {
    "schemaVersion": 1,
    "truncated": false
  }
}
```

预期业务错误返回：

```json
{
  "ok": false,
  "error": {
    "code": "migration_required",
    "message": "检测到旧版罗盘数据，需要先迁移。",
    "details": {}
  },
  "warnings": [],
  "meta": {
    "schemaVersion": 1
  }
}
```

固定错误码：

- `invalid_input`
- `project_not_found`
- `project_identity_ambiguous`
- `migration_required`
- `record_not_found`
- `conflict_detected`
- `sensitive_content`
- `store_busy`
- `store_corrupt`
- `internal_error`

## 3. 任务拆分

### Task 1：建立“借鉴优先”来源审计门

**Files:**

- Create: `docs/research/compass-v1-source-audit.md`
- Create: `THIRD_PARTY_NOTICES.md`
- Modify: `scripts/check.mjs`

- [ ] 1.1 建立来源矩阵，至少记录 Hermes Agent、Engram、memsearch、agentmemory、Matt Pocock Skills、codebase-memory-mcp 和 Aider Repo Map。

每个来源必须填写：

```text
仓库与主页
固定 commit / 版本
许可证
准备复用的机制
准备直接复用的文件或测试
需要改写的部分
不采用的部分及原因
```

- [ ] 1.2 在 `THIRD_PARTY_NOTICES.md` 为实际复制或改写的代码预留正式记录格式，但不能在尚未复制时声称已经复用。
- [ ] 1.3 在来源审计中将每个 MVP 机制映射到来源：

```text
项目身份与 topic key       → Engram
记录修订、软删除与冲突     → Engram / agentmemory
人类可读权威源与派生索引   → memsearch
自动学习事件与冷热分层     → Hermes
ADR 保存门槛              → Matt Pocock Skills
有界召回与相关性预算       → Aider Repo Map
基线覆盖与新鲜度           → codebase-memory-mcp
```

- [ ] 1.4 对没有可直接复用代码的部分明确标成“薄胶水实现”，并限制在项目身份归一化、文件路径和适配器转换。
- [ ] 1.5 给 `scripts/check.mjs` 增加检查：README 中列出的直接代码复用来源必须能在 `THIRD_PARTY_NOTICES.md` 找到记录。
- [ ] 1.6 运行：

```bash
node scripts/check.mjs
```

预期：旧实现阶段可能因后续契约尚未改造而失败，但新增的来源审计检查通过；记录失败项，不为通过检查而恢复旧 README 文案。

- [ ] 1.7 如获提交授权：

```bash
git add docs/research/compass-v1-source-audit.md THIRD_PARTY_NOTICES.md scripts/check.mjs
git commit -m "docs: 建立罗盘 1.0 复用来源审计"
```

### Task 2：建立 1.0 测试入口和固定契约

**Files:**

- Create: `tests/compass-v1/helpers.mjs`
- Create: `tests/compass-v1/bundle-contract.test.mjs`
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `scripts/check.mjs`

- [ ] 2.1 先写失败测试，断言：

```js
assert.equal(pkg.version, "1.0.0");
assert.equal(codexManifest.version, "1.0.0");
assert.equal(codexManifest.mcpServers, "./.mcp.json");
assert.deepEqual(codexManifest.interface.defaultPrompt, [
  "罗盘",
  "罗盘，记住这个项目的关键约束",
  "罗盘，查看当前项目认知",
]);
```

- [ ] 2.2 在测试中断言旧入口不再出现在 Skill、Codex manifest 和 Claude manifest：

```js
for (const retired of ["罗盘开工", "罗盘收工", "切片", "规划目标"]) {
  assert.equal(bundleText.includes(retired), false);
}
```

- [ ] 2.3 在 `tests/compass-v1/helpers.mjs` 提供：

- 创建临时 `COMPASS_HOME`；
- 初始化临时 Git 仓库；
- 设置远端；
- 写入 fixture 文件；
- 运行 CLI；
- 读取 JSON 输出；
- 测试结束递归清理。

- [ ] 2.4 修改 `package.json`：

```json
{
  "version": "1.0.0",
  "scripts": {
    "build:mcp": "esbuild plugins/compass-workflow/mcp/src/server.mjs --bundle --platform=node --format=esm --target=node20 --outfile=plugins/compass-workflow/mcp/dist/server.mjs",
    "test:v1": "node --test tests/compass-v1/*.test.mjs",
    "check": "pnpm build:mcp && pnpm test:v1 && node scripts/check.mjs"
  },
  "devDependencies": {
    "@modelcontextprotocol/sdk": "1.29.0",
    "esbuild": "0.28.1"
  }
}
```

保留现有发布命令。依赖只用于 MCP 源码和构建；CLI 与分发后的 MCP 单文件不得要求用户运行 `pnpm install`。

- [ ] 2.5 运行失败测试：

```bash
pnpm install
pnpm test:v1
```

预期：因 manifest、MCP 和新 Skill 尚未实现而失败。

- [ ] 2.6 将 `scripts/check.mjs` 中所有要求旧目标、切片、开工、收工和 legacy v2 兼容文案的检查删除，替换为 1.0 契约检查。
- [ ] 2.7 暂不伪造实现让测试通过。
- [ ] 2.8 如获提交授权：

```bash
git add package.json pnpm-lock.yaml scripts/check.mjs tests/compass-v1
git commit -m "test: 固定罗盘 1.0 插件契约"
```

### Task 3：实现路径、错误和原子 JSON 存储

**Files:**

- Create: `plugins/compass-workflow/core/constants.mjs`
- Create: `plugins/compass-workflow/core/errors.mjs`
- Create: `plugins/compass-workflow/core/paths.mjs`
- Create: `plugins/compass-workflow/core/atomic-store.mjs`
- Create: `tests/compass-v1/atomic-store.test.mjs`

- [ ] 3.1 先写失败测试：

- `COMPASS_HOME` 存在时完全覆盖默认目录。
- 未设置时解析到用户目录下 `.compass`，测试只验证路径字符串，不执行写入。
- 原子写入后 JSON 可解析。
- 中途失败不破坏旧文件。
- 同一记录的并发写入只有一个持锁者。
- 超时锁返回 `store_busy`。
- 损坏 JSON 返回 `store_corrupt`，不自动覆盖。

- [ ] 3.2 运行：

```bash
node --test tests/compass-v1/atomic-store.test.mjs
```

预期：模块不存在，失败。

- [ ] 3.3 在 `constants.mjs` 固定：

```js
export const SCHEMA_VERSION = 1;
export const PRODUCT_VERSION = "1.0.0";
export const LOCK_TIMEOUT_MS = 1500;
export const RECALL_MAX_ITEMS = 12;
export const RECALL_MAX_CHARS = 2600;
```

- [ ] 3.4 在 `errors.mjs` 实现带 `code`、`message`、`details` 的 `CompassError`，只使用固定错误码。
- [ ] 3.5 在 `paths.mjs` 实现 `resolveCompassHome(env)`、`registryPath()`、`projectDir(projectId)` 和安全子路径拼接。
- [ ] 3.6 在 `atomic-store.mjs` 实现：

1. `mkdir` 父目录；
2. 用 `wx` 创建 `<target>.lock`；
3. 写入同目录随机临时文件；
4. `fsync`；
5. `rename` 原子替换；
6. 删除锁；
7. `finally` 清理临时文件。

- [ ] 3.7 锁文件写入 PID 和时间。超过可配置 stale 时间时只能由 `doctor --repair-locks` 清理，普通写入不能静默抢锁。
- [ ] 3.8 运行：

```bash
node --test tests/compass-v1/atomic-store.test.mjs
```

预期：全部通过。

- [ ] 3.9 如获提交授权：

```bash
git add plugins/compass-workflow/core tests/compass-v1/atomic-store.test.mjs
git commit -m "feat: 实现罗盘原子本地存储"
```

### Task 4：实现稳定项目身份

**Files:**

- Create: `plugins/compass-workflow/core/project-identity.mjs`
- Create: `tests/compass-v1/project-identity.test.mjs`

- [ ] 4.1 先写失败测试：

- 同一 Git 远端的两个本地路径解析为同一 `projectId`。
- HTTPS 与 SSH 形式的同一 GitHub 远端归一为同一 fingerprint。
- URL 中的用户名、令牌、query 和 fragment 不进入 registry。
- 不同远端不能合并。
- worktree 与主工作树解析为同一项目。
- 无远端仓库移动后返回 `project_identity_ambiguous`，不能凭猜测自动合并。
- 非 Git 目录以 canonical realpath 建立路径身份。

- [ ] 4.2 运行：

```bash
node --test tests/compass-v1/project-identity.test.mjs
```

预期：模块不存在，失败。

- [ ] 4.3 按顺序采集身份：

1. `git rev-parse --show-toplevel`
2. `git rev-parse --git-common-dir`
3. `git remote get-url origin`
4. `git rev-list --max-parents=0 HEAD`
5. canonical realpath

- [ ] 4.4 远端归一化只保留 host 与 owner/repo，删除凭据、端口默认值、`.git`、query 和 fragment。
- [ ] 4.5 fingerprint 使用 Node `crypto.createHash("sha256")`；`projectId` 使用前 20 个十六进制字符并加 `prj_`。
- [ ] 4.6 身份优先级：

```text
归一化远端
> Git common-dir + root commit
> canonical realpath
```

无远端项目出现可能复制或移动的歧义时要求用户通过后续治理动作确认，不自动合并。

- [ ] 4.7 registry 只保存去敏后的 fingerprint 和已知根路径。
- [ ] 4.8 运行：

```bash
node --test tests/compass-v1/project-identity.test.mjs
```

预期：全部通过。

- [ ] 4.9 如获提交授权：

```bash
git add plugins/compass-workflow/core/project-identity.mjs tests/compass-v1/project-identity.test.mjs
git commit -m "feat: 实现稳定项目身份解析"
```

### Task 5：实现记录校验、隐私、经验生命周期与冲突

**Files:**

- Create: `plugins/compass-workflow/core/record-schema.mjs`
- Create: `plugins/compass-workflow/core/privacy.mjs`
- Create: `plugins/compass-workflow/core/memories.mjs`
- Create: `tests/compass-v1/memory-lifecycle.test.mjs`
- Create: `tests/compass-v1/privacy.test.mjs`

- [ ] 5.1 先写记录校验失败测试：

- 缺少 `projectId`、`title`、`content`、`authority` 或 `lifecycle` 时返回 `invalid_input`。
- 非法枚举被拒绝。
- 未知字段被拒绝，避免静默写入错误数据。
- 自动候选只能从 `ai-inferred/candidate` 开始。
- 显式“记住”生成 `user-confirmed/active`。

- [ ] 5.2 先写生命周期失败测试：

- 完全相同内容查重后不创建新 ID，只增加 provenance 并更新 `updatedAt`。
- 同一主题但内容变化时 revision 加一。
- 修订保留旧记录并建立 `supersedes`。
- 删除执行软删除，将记录转为 `rejected`，正文保留到导出审计；普通搜索不返回。
- 冲突内容不能静默覆盖，双方进入 `needs-review` 并创建 `conflicts/<id>.json`。

- [ ] 5.3 先写隐私失败测试，至少覆盖：

- `sk-...`
- GitHub token
- AWS access key
- PEM private key
- `Authorization: Bearer ...`
- Cookie
- 常见 `.env` 赋值

疑似敏感内容返回 `sensitive_content`，错误信息不得回显原始秘密。

- [ ] 5.4 运行：

```bash
node --test tests/compass-v1/memory-lifecycle.test.mjs tests/compass-v1/privacy.test.mjs
```

预期：模块不存在，失败。

- [ ] 5.5 从来源审计中选定 Engram/agentmemory 的记录状态与冲突测试，按许可证要求复用或改写，并同步更新 `THIRD_PARTY_NOTICES.md`。
- [ ] 5.6 `record-schema.mjs` 只做显式字段校验，不引入 schema 库。
- [ ] 5.7 `memories.mjs` 实现：

- `proposeMemory`
- `confirmMemory`
- `searchMemories`
- `reviseMemory`
- `forgetMemory`
- `listConflicts`

- [ ] 5.8 查重键使用标准化后的 `kind + projectId + title + content + scope` 内容哈希；近似冲突只做标题/模块候选提示，不在 MVP 自建 embedding。
- [ ] 5.9 运行：

```bash
node --test tests/compass-v1/memory-lifecycle.test.mjs tests/compass-v1/privacy.test.mjs
```

预期：全部通过。

- [ ] 5.10 如获提交授权：

```bash
git add plugins/compass-workflow/core tests/compass-v1 THIRD_PARTY_NOTICES.md
git commit -m "feat: 实现经验记忆生命周期与隐私门禁"
```

### Task 6：实现基线事实、证据和有界召回

**Files:**

- Create: `plugins/compass-workflow/core/baseline.mjs`
- Create: `plugins/compass-workflow/core/recall.mjs`
- Create: `tests/compass-v1/baseline-recall.test.mjs`

- [ ] 6.1 先写失败测试：

- `baseline-fact` 必须至少有一个证据或处于 `candidate`。
- 正式事实证据包含路径及 Git 状态。
- 证据文件不存在时，验证将事实改为 `needs-review`，不删除旧事实。
- query 与模块、路径、标题、正文匹配时按固定权重排序。
- `active` 高于 `candidate`，`user-confirmed` 高于 `ai-inferred`，但更相关的当前事实不能被不相关偏好挤掉。
- 返回不超过 12 条且序列化正文不超过 2600 字符。
- 截断时 `meta.truncated=true`。
- 无覆盖区域明确返回 `coverage.status="partial"`。

- [ ] 6.2 运行：

```bash
node --test tests/compass-v1/baseline-recall.test.mjs
```

预期：模块不存在，失败。

- [ ] 6.3 从 codebase-memory-mcp 的覆盖/新鲜度测试和 Aider Repo Map 的有界相关性思路中选择可复用部分，记录 commit 与许可证。
- [ ] 6.4 `baseline.mjs` 实现：

- `upsertBaselineFact`
- `verifyBaselineFact`
- `searchBaseline`
- `updateProfileCoverage`

- [ ] 6.5 `recall.mjs` 实现固定可解释评分：

```text
模块精确匹配          +40
路径前缀匹配          +30
标题关键词匹配        +20
正文关键词匹配        +10
active                +8
user-confirmed        +6
evidence-supported    +4
needs-review          -20
候选                  -8
```

每条返回 `matchReasons`，便于“查看为什么召回”。

- [ ] 6.6 `getProjectBrief` 先返回 profile，再在剩余预算中混合基线和经验；不得读取原始聊天。
- [ ] 6.7 运行：

```bash
node --test tests/compass-v1/baseline-recall.test.mjs
```

预期：全部通过。

- [ ] 6.8 如获提交授权：

```bash
git add plugins/compass-workflow/core tests/compass-v1/baseline-recall.test.mjs THIRD_PARTY_NOTICES.md
git commit -m "feat: 实现证据化基线与有界召回"
```

### Task 7：建立共享服务层与 CLI

**Files:**

- Create: `plugins/compass-workflow/core/service.mjs`
- Create: `plugins/compass-workflow/scripts/compass-cli.mjs`
- Create: `plugins/compass-workflow/scripts/compass-doctor.mjs`
- Create: `plugins/compass-workflow/scripts/compass-export.mjs`
- Create: `tests/compass-v1/cli.test.mjs`

- [ ] 7.1 先写失败测试，使用临时 `COMPASS_HOME` 调用：

```bash
node plugins/compass-workflow/scripts/compass-cli.mjs resolve-project --cwd <fixture>
node plugins/compass-workflow/scripts/compass-cli.mjs brief --cwd <fixture>
node plugins/compass-workflow/scripts/compass-cli.mjs remember --cwd <fixture>
node plugins/compass-workflow/scripts/compass-cli.mjs propose --cwd <fixture>
node plugins/compass-workflow/scripts/compass-cli.mjs view --cwd <fixture>
node plugins/compass-workflow/scripts/compass-cli.mjs revise --cwd <fixture>
node plugins/compass-workflow/scripts/compass-cli.mjs forget --cwd <fixture>
```

写操作 payload 从 stdin 读取 JSON；stdout 只输出服务返回信封；诊断信息写 stderr。

- [ ] 7.2 测试未知命令和无效 JSON 返回 `invalid_input`，不得输出 stack trace 或原始秘密。
- [ ] 7.3 测试 `doctor` 是只读的；只有显式 `--repair-locks` 才能删除确认过期的锁。
- [ ] 7.4 测试 `export` 只写用户指定路径，导出 profile、基线、经验、冲突和迁移报告，不导出派生索引。
- [ ] 7.5 运行：

```bash
node --test tests/compass-v1/cli.test.mjs
```

预期：模块不存在，失败。

- [ ] 7.6 `service.mjs` 统一实现所有 use case。CLI 只做参数解析、stdin/stdout 和错误映射。
- [ ] 7.7 `doctor` 检查：

- home 权限和目录结构；
- registry 可解析；
- 项目记录可解析；
- 悬挂 revision/supersedes；
- 孤立冲突；
- 陈旧锁；
- 派生索引可重建性；
- 是否存在待迁移旧布局。

- [ ] 7.8 运行：

```bash
node --test tests/compass-v1/cli.test.mjs
```

预期：全部通过。

- [ ] 7.9 如获提交授权：

```bash
git add plugins/compass-workflow/core/service.mjs plugins/compass-workflow/scripts tests/compass-v1/cli.test.mjs
git commit -m "feat: 提供罗盘共享服务与命令行接口"
```

### Task 8：实现旧版强制迁移

**Files:**

- Create: `plugins/compass-workflow/core/migration.mjs`
- Create: `plugins/compass-workflow/scripts/compass-migrate-v1.mjs`
- Create: `tests/compass-v1/migration.test.mjs`
- Create: `plugins/compass-workflow/skills/compass-workflow/references/migration.md`

- [ ] 8.1 先写失败测试，fixture 同时覆盖：

- `docs/compass/baselines/*.md`
- `docs/能力基线/*.md`
- `docs/compass/goals/*.md`
- `docs/compass/cuts/*.md`
- `docs/superpowers/plans/*.md`

- [ ] 8.2 断言未迁移时：

- `resolve-project` 可以识别项目；
- `doctor` 和 `migrate --dry-run` 可以执行；
- `brief`、`remember`、`view` 返回 `migration_required`。

- [ ] 8.3 断言 dry-run：

- 列出会导入的基线；
- 列出只报告、不导入的目标/切片/计划；
- 不创建 `~/.compass/projects/<id>/`。

- [ ] 8.4 断言 apply：

- Markdown 按 H2 章节拆成候选基线；
- 每条记录含源文件、内容哈希、Git commit、dirty 状态；
- 所有导入记录为 `ai-inferred/candidate`；
- 创建 `migrations/1.0.0.json`；
- 创建人类可读 `migrations/1.0.0.md`；
- 不修改 fixture 仓库任何文件。

- [ ] 8.5 断言幂等：

- 相同输入重复迁移不重复创建记录；
- 输入变化后要求新 dry-run；
- 失败后无半写 migration marker；
- 成功后 1.0 不再读取旧布局。

- [ ] 8.6 运行：

```bash
node --test tests/compass-v1/migration.test.mjs
```

预期：模块不存在，失败。

- [ ] 8.7 实现 `detectLegacyLayout`、`planMigration`、`applyMigration` 和 `readMigrationStatus`。
- [ ] 8.8 迁移报告明确写：

```text
已导入：旧基线候选
未导入：目标、切片、计划、审计、对话导出
未删除：目标项目内全部旧文件
下一步：通过“查看待确认基线”逐条验证
```

- [ ] 8.9 运行：

```bash
node --test tests/compass-v1/migration.test.mjs
```

预期：全部通过。

- [ ] 8.10 如获提交授权：

```bash
git add plugins/compass-workflow/core/migration.mjs plugins/compass-workflow/scripts/compass-migrate-v1.mjs plugins/compass-workflow/skills/compass-workflow/references/migration.md tests/compass-v1/migration.test.mjs
git commit -m "feat: 实现罗盘 1.0 强制数据迁移"
```

### Task 9：实现 bundled MCP 薄适配层

**Files:**

- Create: `plugins/compass-workflow/.mcp.json`
- Create: `plugins/compass-workflow/mcp/src/server.mjs`
- Generate: `plugins/compass-workflow/mcp/dist/server.mjs`
- Create: `tests/compass-v1/mcp.test.mjs`
- Modify: `plugins/compass-workflow/.codex-plugin/plugin.json`
- Modify: `scripts/check.mjs`

- [ ] 9.1 先写失败测试，直接启动 MCP stdio server，完成 `initialize` 与 `tools/list`。
- [ ] 9.2 断言工具名与 README 一致：

```text
resolve_project
get_project_brief
search_baseline
upsert_baseline_fact
verify_baseline
propose_memory
confirm_memory
search_memories
revise_memory
forget_memory
list_conflicts
review_stale
doctor
```

- [ ] 9.3 至少为下列工具写端到端调用测试：

- `resolve_project`
- `get_project_brief`
- `propose_memory`
- `confirm_memory`
- `search_memories`
- `forget_memory`
- `doctor`

- [ ] 9.4 断言 MCP 与 CLI 对相同输入返回同一 `data` 和错误码。
- [ ] 9.5 运行：

```bash
node --test tests/compass-v1/mcp.test.mjs
```

预期：server 不存在，失败。

- [ ] 9.6 使用 `@modelcontextprotocol/sdk` 的 `McpServer` 与 `StdioServerTransport`。工具 handler 只调用 `service.mjs`，不包含存储和业务规则。
- [ ] 9.7 `.mcp.json`：

```json
{
  "compass": {
    "command": "node",
    "args": ["${PLUGIN_ROOT}/mcp/dist/server.mjs"]
  }
}
```

- [ ] 9.8 Codex manifest 增加：

```json
"mcpServers": "./.mcp.json"
```

- [ ] 9.9 运行：

```bash
pnpm build:mcp
node --test tests/compass-v1/mcp.test.mjs
```

预期：全部通过。

- [ ] 9.10 在临时空目录中只复制插件分发目录，不复制根 `node_modules`，启动 `mcp/dist/server.mjs` 并运行一次 `tools/list`。

预期：证明分发产物无外部运行时依赖。

- [ ] 9.11 `scripts/check.mjs` 检查 `.mcp.json`、manifest 路径和 dist 文件存在。
- [ ] 9.12 如获提交授权：

```bash
git add package.json pnpm-lock.yaml plugins/compass-workflow/.mcp.json plugins/compass-workflow/.codex-plugin/plugin.json plugins/compass-workflow/mcp scripts/check.mjs tests/compass-v1/mcp.test.mjs
git commit -m "feat: 打包罗盘本地 MCP 工具"
```

### Task 10：重写唯一用户 Skill

**Files:**

- Rewrite: `plugins/compass-workflow/skills/compass-workflow/SKILL.md`
- Create: `plugins/compass-workflow/skills/compass-workflow/references/baseline-probing.md`
- Create: `plugins/compass-workflow/skills/compass-workflow/references/memory-policy.md`
- Create: `plugins/compass-workflow/skills/compass-workflow/references/privacy-policy.md`
- Modify: `plugins/compass-workflow/skills/compass-workflow/agents/openai.yaml`
- Modify: `tests/compass-v1/bundle-contract.test.mjs`

- [ ] 10.1 先扩展失败测试，断言 Skill metadata：

- 仅在用户明确说“罗盘”或罗盘已在当前任务激活时使用；
- 普通开发任务不得自动加载；
- `记住`和`查看`只有在已激活或与“罗盘”同句时属于罗盘；
- 不注册自动 Stop hook；
- 不读取或修改 `AGENTS.md`、`CLAUDE.md`；
- 不包含旧入口。

- [ ] 10.2 运行：

```bash
node --test tests/compass-v1/bundle-contract.test.mjs
```

预期：旧 Skill 导致失败。

- [ ] 10.3 重写 `SKILL.md`，固定三种路由：

```text
罗盘 [可选意图] → resolve_project → 迁移门 → get_project_brief
记住 <内容>      → 隐私判断 → confirm_memory
查看 [筛选]      → search_baseline + search_memories
```

- [ ] 10.4 MCP 可用时优先调用 MCP；MCP 不可用时调用 `compass-cli.mjs`。两个路径必须使用同一 payload。
- [ ] 10.5 激活后在高价值事件现场调用 `propose_memory`，不等待无法保证触发的任务结束事件。
- [ ] 10.6 自动候选在 MVP 中一律保持 `ai-inferred/candidate`。不实现自动提升 `active`，先用真实数据验证误保存率。
- [ ] 10.7 `baseline-probing.md` 定义广浅初始化：

1. 读取项目清单、入口文档、包清单、配置和测试入口；
2. 用 `rg --files` 记录实际查看范围；
3. 每条事实绑定实际证据；
4. 未查看区域进入 coverage unknowns；
5. 不为了“完整”全量读取仓库。

- [ ] 10.8 `memory-policy.md` 定义价值门槛、ADR 三条件、候选/确认/修订/冲突处理。
- [ ] 10.9 `privacy-policy.md` 定义不得保存的内容和敏感命中后的用户提示。
- [ ] 10.10 `openai.yaml` 与 manifest starter prompts 只展示三种新交互。
- [ ] 10.11 运行：

```bash
node --test tests/compass-v1/bundle-contract.test.mjs
```

预期：全部通过。

- [ ] 10.12 如获提交授权：

```bash
git add plugins/compass-workflow/skills/compass-workflow tests/compass-v1/bundle-contract.test.mjs
git commit -m "feat: 重写罗盘单入口交互"
```

### Task 11：直接移除旧版运行时

**Files:**

- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/baseline-drift-check.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/baseline-freshness.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/baseline-guard.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/codex-thread-export.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-baseline-lint.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-doctor.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-index.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-migrate-legacy.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-new-baseline.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-new-cut.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-new-goal.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-survey-stats.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-update-check.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/compass-upgrade.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/scripts/init-compass.mjs`
- Delete: `plugins/compass-workflow/skills/compass-workflow/references/review-guide.md`
- Delete: `plugins/compass-workflow/skills/compass-workflow/references/templates.md`
- Delete: `plugins/compass-workflow/skills/compass-workflow/references/workflow.md`
- Delete: `plugins/compass-workflow/skills/compass-workflow/references/migration-guide.md`
- Modify: `plugins/compass-workflow/.claude-plugin/plugin.json`
- Modify: `plugins/compass-workflow/hooks/hooks.json`
- Modify: `scripts/check.mjs`
- Modify: `scripts/release.mjs`

- [ ] 11.1 先给 bundle contract 增加断言：上述旧文件全部不存在。
- [ ] 11.2 运行：

```bash
node --test tests/compass-v1/bundle-contract.test.mjs
```

预期：旧文件仍存在，失败。

- [ ] 11.3 一次性删除旧运行时和旧 references，不保留兼容脚本、别名或弃用提示。
- [ ] 11.4 保持 `hooks/hooks.json` 为：

```json
{
  "hooks": {}
}
```

- [ ] 11.5 更新 Claude manifest 的描述和入口，但若 Claude 不支持 bundled MCP，则明确只提供 Skill + CLI fallback，不复制 MCP 业务逻辑。
- [ ] 11.6 重写 `scripts/check.mjs` 的旧版 smoke checks，保留并更新：

- manifest/marketplace JSON；
- 版本同步；
- 无自动 hook；
- Skill 显式触发；
- 不接触项目 agent 指令；
- MCP bundle 可启动；
- CLI 失败开放；
- 来源与许可证；
- release staging 范围。

- [ ] 11.7 更新 `scripts/release.mjs`：

- 不再更新已删除的 `init-compass.mjs` VERSION；
- 发布前运行 `pnpm check`；
- stage `core/`、`mcp/`、根 `scripts/`、`.mcp.json`、Skill、manifest、notices；
- 仍要求干净工作区；
- 不改变“未经用户明确要求不执行 release”的规则。

- [ ] 11.8 运行：

```bash
pnpm check
```

预期：全部通过。

- [ ] 11.9 使用 `rg` 确认分发目录没有旧交互：

```bash
rg -n "罗盘开工|罗盘收工|compass-new-cut|compass-new-goal|active cut|规划目标" plugins/compass-workflow scripts/check.mjs
```

预期：无输出。迁移文档可以出现“旧目标/切片”作为不导入说明，但不得出现可执行旧命令。

- [ ] 11.10 如获提交授权：

```bash
git add -A plugins/compass-workflow scripts/check.mjs scripts/release.mjs
git commit -m "refactor: 移除罗盘旧版工作流"
```

### Task 12：同步版本、README 和分发清单

**Files:**

- Modify: `README.md`
- Modify: `package.json`
- Modify: `plugins/compass-workflow/.codex-plugin/plugin.json`
- Modify: `plugins/compass-workflow/.claude-plugin/plugin.json`
- Modify: `.agents/plugins/marketplace.json`
- Modify: `.claude-plugin/marketplace.json`
- Modify: `pnpm-lock.yaml`

- [ ] 12.1 确认所有版本均为 `1.0.0`。
- [ ] 12.2 manifest 文案统一为“项目认知连续性”，不再使用“变更切片管理系统”。
- [ ] 12.3 README 的“项目状态”从“尚未实现”更新为实际实现状态，但不能提前声称未完成能力。
- [ ] 12.4 README 保留破坏性迁移说明、数据路径、隐私边界、MVP 范围和已知限制。
- [ ] 12.5 运行：

```bash
pnpm check
git diff --check
```

预期：全部通过，无 Markdown 尾随空格或 JSON 不一致。

- [ ] 12.6 如获提交授权：

```bash
git add README.md package.json pnpm-lock.yaml .agents/plugins/marketplace.json .claude-plugin/marketplace.json plugins/compass-workflow
git commit -m "docs: 同步罗盘 1.0 产品与分发信息"
```

## 4. 端到端验收

### Task 13：隔离环境验收

**Files:**

- Modify if needed: `tests/compass-v1/*.test.mjs`
- Create: `docs/research/compass-v1-mvp-acceptance.md`

- [ ] 13.1 创建临时 Git 项目 A，设置远端并写入少量源码。
- [ ] 13.2 在空 `COMPASS_HOME` 执行：

```bash
compass-cli resolve-project
compass-cli remember
compass-cli brief
compass-cli view
```

预期：同一项目 ID；记住的内容能在新进程中召回。

- [ ] 13.3 把项目 A 移动到新路径。

预期：有稳定远端时仍解析为同一项目 ID；registry 更新 known root。

- [ ] 13.4 创建具有相同初始 commit 但不同远端的项目 B。

预期：不同项目 ID，不串记忆。

- [ ] 13.5 创建旧版布局项目 C。

预期：激活读写被 `migration_required` 拦截；dry-run 无写入；apply 后旧文件未变化；旧基线成为候选；旧目标/切片只出现在报告。

- [ ] 13.6 同时启动两个写操作。

预期：无 JSON 损坏；失败方得到 `store_busy` 或在锁释放后成功。

- [ ] 13.7 写入敏感 fixture。

预期：拒绝写入，输出不含秘密。

- [ ] 13.8 复制插件目录到不含 `node_modules` 的临时目录并启动 MCP。

预期：`tools/list` 和一次 `get_project_brief` 成功。

- [ ] 13.9 执行：

```bash
pnpm check
git diff --check
git status --short
```

预期：检查通过；只包含本计划范围内的改动。

- [ ] 13.10 在 Codex 桌面版新任务做手工 smoke test：

```text
罗盘
记住，这个测试项目使用事件驱动架构。
查看刚才保存的项目认知。
```

随后新建第二个任务：

```text
罗盘，这个项目采用什么架构？
```

预期：

- 首次激活不加载无关历史；
- “记住”写入罗盘而非平台 Memory；
- “查看”展示来源和状态；
- 第二个任务召回刚才的项目经验；
- 总召回正文不超过 2600 字符；
- 未说“罗盘”的普通开发任务不触发罗盘。

- [ ] 13.11 将手工结果、Token 大小、误召回、漏召回和迁移结果写入 `docs/research/compass-v1-mvp-acceptance.md`。
- [ ] 13.12 如获提交授权：

```bash
git add tests/compass-v1 docs/research/compass-v1-mvp-acceptance.md
git commit -m "test: 验收罗盘 1.0 跨任务闭环"
```

## 5. 发布门槛

只有以下条件全部满足才可以执行 `pnpm release:major` 或显式 `pnpm release -- 1.0.0`：

- [ ] 工作区干净。
- [ ] `pnpm check` 通过。
- [ ] 临时目录中的 MCP bundle 无外部运行时依赖。
- [ ] 跨任务手工 smoke test 通过。
- [ ] 强制迁移的 dry-run、apply、幂等和失败恢复通过。
- [ ] 旧版分发文件和旧入口已删除。
- [ ] `THIRD_PARTY_NOTICES.md` 与实际复用代码一致。
- [ ] README 不再把未实现能力写成已完成。
- [ ] 用户明确授权发布。

发布后不提供 0.4 兼容模式。如发现严重问题，应发布 1.0.x 修复数据或工具行为，不能通过重新启用旧工作流回退产品定义。

## 6. MVP 后续项

下列事项不应混入 1.0 MVP：

- 自动将候选提升为 `active`。
- SQLite/FTS 或向量检索。
- 团队共享仓库存储。
- codebase-memory-mcp 适配器。
- Codex Memory 同步桥。
- monorepo 子项目独立 identity。
- 跨 Agent 写入协调。
- 背景自动化和任何 Stop hook。

MVP 先验证“激活—保存—跨任务召回—治理—迁移”闭环，再根据真实误召回、漏召回、Token 和候选确认数据决定后续功能。
