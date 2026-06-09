---
name: compass-workflow
description: 当用户提到罗盘、compass workflow、能力基线、baseline、cut、sync、survey、audit 时使用；用于初始化或运作一个将「当前真相」与「计划意图」分离的长期 AI 编码项目工作流——通过能力基线记录模块真相、切口 plan 控制变更范围、审计与同步防止漂移。
metadata:
  short-description: 为长期 AI 编码项目维护模块真相与可控切口
---

# 罗盘工作流

## 核心理念

长期 AI 编码项目的最大敌人是「跨会话掌控感丢失」——下次打开对话时，agent 不知道模块现在到底是什么样。罗盘工作流把这件事拆成四层：

- **当前真相**：模块能力基线，存在仓库里，代码什么样就写成什么样。
- **意图**：spec 和 plan，记录「想变成什么样」。
- **执行**：一次只切一刀，小而内聚。
- **防漂移**：改完回写基线，定期审计。

仓库是真相的唯一来源。本 skill 教工作流；项目存储实际的基线、plan、hooks、脚本。

## 启动时先探查

本 skill 触发时，先检查目标仓库已有的罗盘文件：

- `AGENTS.md`
- `docs/compass/`、`docs/compass/index.md`、`docs/compass/baselines/`、`docs/compass/cuts/`
- `docs/能力基线/`
- `docs/engineering/能力基线工作流.md`
- `.claude/commands/{survey,baseline,cut,sync,audit}.md`
- `scripts/compass/baseline-freshness.mjs` 或 `.claude/scripts/baseline-freshness.mjs`
- `scripts/compass/baseline-drift-check.mjs` 或 `.claude/scripts/baseline-drift-check.mjs`

若项目已有本地命令，以本地命令为准；若存在冲突，告知用户并以 `AGENTS.md` 为准。

## 运作规则

1. 改已有模块前，先读它的基线。没有基线且模块非平凡，先 `/baseline` 建。
2. 跨多文件 / 改数据模型 / 改 contract / 改路由，必须先 `/cut` 出 plan，用户确认后再实施。
3. 改完必须 `/sync` 回写基线并归档 plan。漏了 sync，基线漂移失效。
4. 基线只记当前真相，不记「想变成什么样」。
5. `/cut` 对基线只读——plan 引用基线条目，不复制内容。
6. 切口小而内聚，带验收清单；宁可多刀，不一大刀。
7. 用脚本计算漂移，不靠记忆估计新鲜度。

## 命令详解

---

### `/survey [范围]` — 陌生/失控项目的第 0 步

**定位：广、浅、一次性**——产出「模块全景 + 失控度排序」选靶图。不建基线、不深挖、不写 plan。只到「一句话职责 + 失控信号」为止。

**适用条件**：接手陌生 / 已失控的项目，或自己写到记不清的老项目。自己从零起、边界清楚的项目跳过本步，直接 `/baseline`。

**执行步骤：**

1. **抓硬失控信号**（用 git/find，先有客观数据再派 agent）：
   - 各代码区规模（文件数、行数）、git 提交速度与时间跨度
   - 近期各目录改动热度（`git log --since --name-only` 按路径前缀统计 commit 触达次数）
   - 文件级 churn top N（最不稳定的热点文件）
   - 测试覆盖分布（哪些区有测试、哪些核心区裸奔）
   - `docs/archive`、superseded 等反复推翻的痕迹；根目录调试残留（截图堆/临时脚本）
   - 巨石文件（超大单文件 = 黑盒高发地）

2. **派 Explore agent 并行摸各区**（按上一步的规模/热度切分，每区一个）：只要「一句话职责 / 入口文件 / 黑盒度信号（有无测试、超大文件、重构痕迹、双份漂移）」。明确告诉 agent 浅读即可、不要深挖实现。

3. **产出选靶图**，写给用户或落 `docs/compass/surveys/选靶图-<日期>.md`：
   - **顶部**：整体健康度判断（速度/调试残留/巨石/测试不对称/结构债，一句话定性震中在哪）
   - **表格**：模块 | 一句话职责 | 主目录 | 入口 | 失控信号 | 黑盒度（高/中/低）| 优先级（P0/P1/P2）。按失控度排序
   - **末尾**：建议第一刀 `/baseline` 打 X，理由落在客观信号上

4. **交付**：让用户挑第一个 `/baseline` 靶子。不建基线、不提重构方案——只给地图、定下一刀。

> 滑坡警告：`/survey` 是导航层，`/baseline` 是真相层——别混。不要顺手给每个模块写基线，退回全项目普查。

---

### `/baseline <模块>` — 建立/更新模块当前真相档案

**定位**：为模块建立或更新能力基线。以代码为唯一现实，历史 plan/spec 只当意图参考。

**执行步骤：**

1. **定位模块边界**：一个模块 = 能用一句话指代、有相对独立入口、一次重构会话 hold 得住的范围。不必和代码目录严格对齐。定下边界后，找出它在前端和后端的代码主目录、对外路由/页面入口、相关数据模型。
   - **务必在基线顶部写机器可读元数据**（见 `_template.md`）：
     - `baseline-id`：稳定标识，跨文件引用用
     - `baseline-paths`：基线管辖的源码路径前缀，让 sync 兜底 hook 判断「源码改了但基线没同步」
     - `verified-at`：最后核对日期
     - `code-anchor`：基线描述的代码 commit hash，让 audit/freshness 确定性计算漂移。漏标 = 对应护栏失效

2. **多路实摸**（可并行派 agent）：后端实现链路、前端交互、历史设计意图（`docs/superpowers/{plans,specs}/` 里相关文档）。**铁律：以代码为现实，历史 plan/spec 只当意图参考。** 必要时去查实际配置（`.env`）、数据来验证，不要只读代码就下结论。

3. **重点挖「意图与现实的差距」**：找出「声明了但不生效 / 默认关闭 / 从没接通 / 静默失败」这类坑。

4. **产出 / 更新基线**：严格按项目 `docs/compass/baselines/_template.md` 的六块结构，写到 `docs/compass/baselines/<模块中文名>.md`：
   - 第一节：模块定位
   - 第二节：行为契约（「当 X → 应 Y」，可测的标 `[可测]`）
   - 第三节：当前真实状态与差距
   - 第四节：数据模型
   - 第五节：历史决策
   - 第六节：技术债 / 脆弱点
   - 若文件已存在：更新对应条目，不要整体覆盖；更新顶部 `verified-at` / `code-anchor` 和正文「最后核对」

5. **交付**：向用户高亮最关键的 2-3 条差距，请用户做**产品判断**（「该不该这样」），不是凭记忆核对「是不是这样」。不要在这一步就提议重构。

---

### `/cut <模块> [主题]` — 基于基线挑切口写实施 plan

**定位**：从基线差距/技术债中挑一刀，写带验收清单的实施 plan。**对基线只读，唯一可写产物是 plan 文件。**

**硬约束（违反即破坏方法论）：**
1. **基线只读**：本命令只能读 `docs/compass/baselines/`，严禁修改。哪怕发现基线某句不对，也不准在这里改。基线只有 `/baseline`（建档）和 `/sync`（收工回写）能动——因为只有那两步会先把代码从头实摸一遍再落笔。中途改基线 = 把还没发生的事提前写进真相档案。
2. **唯一可写产物 = plan 文件**（`docs/compass/cuts/`）。plan 里不复制基线内容，只引用（写「见基线第三节债 #2」）——否则真相出现两份、必然漂移。
3. 若读基线时发现它确实过期 / 有错：不要在 `/cut` 里改，在交付时提示用户改完先跑 `/baseline` 或 `/sync` 修基线，再回来 `/cut`。

**执行步骤：**

1. **先读基线**：`docs/compass/baselines/<模块>.md`。没有就提示用户先跑 `/baseline <模块>`，不要硬写。

2. **列候选切口菜单**：从基线「第三节差距 + 第六节技术债」提取所有未解决项，逐条评估：
   - **[独立性]**：能否一刀内闭环、不牵连其它模块
   - **[价值]**：对掌控感/正确性的影响
   - **[风险]**：改坏面有多大
   按建议优先级排成菜单交用户挑。列菜单，不替用户拍板。可就菜单和用户头脑风暴发散新切口，但发散产物不写进基线——选定后落进本次 plan 的「技术方案 / 背景」。

3. **选定一刀**：以用户指定 / 勾选的为准。一刀只做一件事，小而内聚，宁可多刀、不一大刀。不替用户扩大范围。

4. **写 plan**：按 `docs/compass/cuts/_template.md` 结构，落到 `docs/compass/cuts/<今天日期>-<模块>-<主题>.md`。必须包含：
   - **范围**：「这一刀做」+「明确不做（后续刀，登记在案）」——边界写死，防范围爆炸
   - **技术方案**：引用基线数据模型与历史决策约束，别推翻踩过坑的决策
   - **任务拆分**：微任务，带文件 `path:line`
   - **顶部 `<!-- baseline-module: <模块> -->` 标注**：施工期间 sync 兜底 hook 对该模块静默，`/sync` 归档后自动恢复监管
   - **进度区**：大任务做一半换对话时靠它接上
   - **✅ 验收清单**：主动列出正常路径 + 边界 + 失败 + 不回归场景。可测的标 `[可测]`
   - 末尾留「阶段 N · 回写基线（`/sync`）」

5. **交付**：请用户审范围（切口大小、「不做」边界、验收清单有无遗漏），确认后才进实施。不要替用户扩大范围，不要确认前就写代码。

---

### 实施 plan

用户确认 `/cut` 的 plan 后，按 plan 的任务拆分逐步实施。遵守项目规则（测试、lint、commit、审批）。

**完成标准**：所有验收清单项通过。不要顺手重构 plan 范围外的代码。

---

### `/sync <模块>` — 回写基线 + 归档 plan

**定位**：整套工作流的命门——基线必须反映实施后的现状。漏了就漂移失效。

**两种用法：**
- **即时 sync（默认）**：在改完的同一对话里直接 `/sync <模块>`——手上有这次 diff 和上下文，能映射回基线条目。别拖到换对话。
- **补录 sync（跨对话）**：改在 A 对话、sync 在 B 对话时，B 没有上下文，必须给锚点：`/sync <模块> 基于 docs/compass/cuts/archive/<plan>`，或指一段 commit 范围，让 agent 读 diff 再回写。

**执行步骤：**

1. **回顾改动**：本次实施（对照刚执行的 plan）到底改了什么——行为、实现链路、数据模型、配置。

2. **回写基线** `docs/compass/baselines/<模块>.md`，逐节同步：
   - 第二节行为契约：新增/变更的「当 X → 应 Y」补上或更新
   - 第三节真实状态：已解决的差距标「✅ 已解决（日期）」或移除；新引入的现实补上
   - 第四节数据模型：schema 变了就更新
   - 第六节技术债：已消除的划掉，新欠的债登记
   - 更新顶部 `verified-at` / `code-anchor`，并更新正文「最后核对」日期与代码 commit hash

3. **归档 plan**：把对应 `docs/compass/cuts/<日期>-<主题>.md` 移到 `docs/compass/cuts/archive/`

4. **提交纪律**（消灭基线声称已落地、代码却没 commit 的悬空风险）：
   - **先落代码 commit**：若本模块源码还有未提交改动，先只提交本模块源码 / 生成物等非基线改动；不要包含 `docs/compass/baselines/`。message 用详细中文：`type: <模块> <这一刀做了什么>`，body 逐条列行为/契约变化
   - **再落 sync commit**：回写基线、归档 plan 后，只提交基线文件 + 归档 plan + 必要 docs 索引；不要包含 docs 之外的代码文件
   - **范围纪律**：只处理本模块相关文件，绝不 `git add -A` 一把梭。工作区若有跨模块改动，留给各自的 sync
   - **锚点纪律**：基线「最后核对」和 `code-anchor` 指向代码 commit hash，不是 sync 文档 commit hash。若本次没有代码 commit（纯补录真相），写清楚锚点依据

5. **刷新罗盘首页**：跑 `node scripts/compass/compass-index.mjs --write`

6. **交付**：向用户报告基线哪些条目变了（前后对比）+ 本次 commit 的 hash 与 message。

---

### `/audit <模块>` — 只读核对基线 vs 代码

**定位**：信任前体检——只读核对基线断言与代码现实，产出漂移报告。绝不改基线、不改代码。

**用途**：新对话信任某基线前先体检，或定期巡检防腐烂。

**执行步骤：**

1. **读基线** `docs/compass/baselines/<模块>.md`，注意顶部 `baseline-paths` 管辖路径。没有基线就提示先 `/baseline`。

2. **实摸代码**（可并行派 agent）：精读 `baseline-paths` 指向的当前代码。以代码为唯一现实，基线只是待验的声明。

3. **逐条核对断言**：对基线第一节（对外能力）、第二节（行为契约每条「当 X → 应 Y」）、第三节（真实状态）、第四节（数据模型）的每一条，核对代码是否仍如此。

4. **新鲜度（跑脚本）**：`node scripts/compass/baseline-freshness.mjs <模块>` —— 读基线的 commit 锚点，确定性算出 `baseline-paths` 自锚点以来的 drift commit 数 + 当前未提交改动。drift > 0 说明基线可能过时；有未提交改动说明真相悬空。
   - 若用户想做全局巡检而非单模块 audit，跑 `node scripts/compass/baseline-drift-check.mjs`。它只报告所有基线的 drift，不改文件。

5. **产出漂移报告**（不写进基线，交付给用户），逐条标：
   - **✅ 一致** — 代码确实如基线所述
   - **⚠️ 存疑** — 代码模糊 / 需产品判断 / 无法只读确认，说明原因
   - **❌ 已漂移** — 代码已和基线不符，附 `file:line` 证据

   末尾给整体可信度判断 + 建议：哪些条该 `/sync` 修。

6. **交付**：把报告给用户。有 ❌ 就建议先 `/sync` 修正再信任这份基线。绝不在 audit 里擅自改基线或代码——审计与修正分开，人决定修哪些。

## 脚本触发时机

按项目的罗盘布局使用对应路径（v2: `scripts/compass/`，legacy: `.claude/scripts/`）：

- `init-compass` 后、新建/更新基线后、创建/更新/归档 cut 后、`/sync` 完成后：跑 `compass-index.mjs --write`
- `/audit <模块>` 期间：先跑 `baseline-freshness.mjs <模块>`，再写审计报告
- 用户询问整体罗盘健康度 / drift / 哪些基线过期时：跑 `baseline-drift-check.mjs`
- 小 bug / 单组件样式 / 一次性脚本等非罗盘场景：不跑罗盘脚本

若脚本缺失，提示用户并提供运行 `init-compass` 或复制脚本的选项。

## Hook 兜底机制

罗盘提供 Stop 事件 hook（`baseline-guard.mjs`），在对话收尾时自动检测漂移风险：

**工作原理：**
- 遍历所有 baseline 的 `baseline-paths` 元数据
- 对比 `git status` 未提交改动
- 若某模块源码有改动但基线未同步 → 提醒用户 `/sync`
- 智能静默：进行中 cut 声明的模块（`<!-- baseline-module: <模块> -->`）不会被 nag
- 失败开放：任何异常静默 exit 0，绝不卡用户

**安装：** 运行 `init-compass --with-hooks` 即可：
1. 复制 `baseline-guard.mjs` 到 `.claude/hooks/`
2. 合并 Stop hook 配置到 `.claude/settings.json`（不覆盖已有配置）

配置效果（`.claude/settings.json`）：
```json
{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/hooks/baseline-guard.mjs\"",
            "timeout": 10
          }
        ]
      }
    ]
  }
}
```

**注意：** hook 是兜底提醒，不是强制拦截。用户若表示先不 sync，照办即可。hook 不会自动执行 `/sync`、不会修改基线或代码。

## 与 Superpowers 的协作

默认工作流 = 罗盘 + Superpowers。OpenSpec 不是默认流程，除非项目显式采用。

- 罗盘 baseline/audit/sync：当前真相与漂移控制
- Superpowers：头脑风暴、设计 spec、详细实施 plan
- 罗盘 cut：可控实施切片，可引用 Superpowers spec/plan，不复制内容到基线

**决策规则：**
- 小改动：直接动手
- 已有复杂模块、真相不明：先 baseline，再 cut
- 模糊新功能：先 Superpowers 头脑风暴/spec，再对齐 baseline 和 cut
- Contract/模型/API/跨模块行为变更：baseline 当前现实，用 Superpowers spec 或项目文档定目标
- 任何实施改变现实后：无论是否用了 Superpowers，都要 sync 基线

若 Superpowers 未安装，不要假装可用——用罗盘 + 仓库文档即可。

## 初始化

若仓库缺少罗盘文件且用户要求初始化：

1. 按需读 `references/migration-guide.md`
2. 从仓库根目录跑 `node <skill-dir>/scripts/init-compass.mjs`
   - `--force`：覆盖已有罗盘模板/脚本（仅用户显式要求时用）
   - `--claude-link`：创建缺失的 `CLAUDE.md` 并写入 `@AGENTS.md` 引用（仅用户显式要求时用）
   - `--legacy-layout`：使用旧版 `docs/能力基线/` + `docs/superpowers/plans/` 布局（仅项目已有旧布局时用）
3. 告知用户哪些文件被创建或更新
4. 告知用户 `docs/compass/index.md`（或 legacy `docs/能力基线/_index.md`）是人类阅读入口
5. 在用户指定目标模块或要求 `/survey` 之前，不要建模块基线

## 参考文档

- 通俗概述：`references/introduction.md`
- 完整工作流：`references/workflow.md`
- 模板参考：`references/templates.md`
- 安装到新仓库：`references/migration-guide.md`
