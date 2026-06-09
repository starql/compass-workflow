# Compass Workflow 罗盘工作流入门

这份文档写给第一次接触罗盘工作流的人。读完以后，你应该能知道三件事：

- 罗盘是什么
- 罗盘有什么用
- 一个项目接入罗盘后，平时怎么用

## 安装罗盘

罗盘建议全局安装到你日常使用的 agent 环境里。是否让某个项目正式采用罗盘，则通过 `init-compass` 按项目决定。

### Codex Plugin / Marketplace

推荐 Codex 使用这个方式：

```bash
codex plugin marketplace add starql/compass-workflow --ref main
codex plugin add compass-workflow@compass-workflow
```

安装后重启 Codex，或新开一个 Codex 线程，让插件里的 Skill 进入会话可用列表。

如果这是私有仓库，当前机器需要先有访问权限：

```bash
gh auth login -h github.com
gh auth setup-git
```

或者在环境变量里提供有仓库读取权限的 token：

```bash
export GH_TOKEN=...
```

后续更新：

```bash
codex plugin marketplace upgrade compass-workflow
codex plugin add compass-workflow@compass-workflow
```

### Claude Code Plugin / Marketplace

推荐 Claude Code 使用这个方式：

```bash
claude plugin marketplace add starql/compass-workflow
claude plugin install compass-workflow@compass-workflow --scope user
```

安装后重启 Claude Code，或新开一个 Claude Code 会话。

后续更新：

```bash
claude plugin marketplace update compass-workflow
claude plugin update compass-workflow
```

### Codex Skill 直接安装

如果暂时不用插件系统，也可以用 Codex 自带的 Skill 安装器安装：

```bash
python3 ~/.codex/skills/.system/skill-installer/scripts/install-skill-from-github.py \
  --repo starql/compass-workflow \
  --path skills/compass-workflow
```

安装后同样需要重启 Codex。

安装完成后，在目标项目根目录对 agent 说“使用罗盘初始化这个项目”，或直接运行：

```bash
node ~/.codex/skills/compass-workflow/scripts/init-compass.mjs
```

如果你不在目标项目根目录，也可以显式指定项目路径：

```bash
node ~/.codex/skills/compass-workflow/scripts/init-compass.mjs --root /path/to/project
```

初始化会把罗盘目录、脚本、模板和 `AGENTS.md` 项目规则写入目标项目。Skill 负责教 agent 怎么做，项目里的 `AGENTS.md` 负责让后续 agent 都知道这个项目采用罗盘。

## 1. 罗盘是什么

罗盘工作流是一套给 AI 长项目使用的“项目导航系统”。

普通 AI coding 很擅长完成单次任务：写一个功能、修一个 bug、重构一段代码。但项目一旦做久，就会出现另一个问题：

> 人会忘，AI 会换对话，旧 plan 会过期。那下一个 agent 进来时，怎么知道这个模块现在真实是什么样？

罗盘工作流的核心答案是：

> 把“当前真相”写进仓库。每次改动先看真相，改完再把新真相写回去。

所以罗盘不是一个单纯的 prompt，也不是一个单纯的文档模板。它是一个闭环：

```text
看地图 → 选一刀 → 实施 → 更新地图 → 下次继续从新地图出发
```

## 2. 它解决什么问题

长项目失控，往往不是因为没文档，而是因为文档里混了太多东西：

- 以前打算做什么
- 实际后来做成了什么
- 哪些功能真的接通了
- 哪些只是 UI 有入口
- 哪些字段还在用
- 哪些 plan 已经过期
- 哪些历史坑不能随便推翻

时间一长，项目会变成这样：

```text
代码是现实
plan 是愿望
文档是历史
AI 记忆是幻觉
人也不确定哪个能信
```

罗盘要解决的就是这个混乱。它把信息分成几类：

- **baseline / 能力基线**：这个模块现在真实是什么。
- **cut / 切口计划**：这一次准备改什么，明确做和不做。
- **sync / 回写**：代码改完后，把新的现实写回 baseline。
- **audit / 审计**：怀疑 baseline 过期时，只读核对它和代码是否一致。
- **survey / 选靶**：项目陌生或失控时，先粗看全局，决定第一刀打哪里。

## 3. 一句话区分 plan 和 baseline

最容易混的是 plan 和 baseline。

一句话：

> Plan 记录“我要做什么”，baseline 记录“现在是什么”。

更直白一点：

```text
plan = 施工方案
baseline = 当前地图
sync = 施工后更新地图
audit = 检查地图有没有过期
survey = 迷路时先看全局
```

罗盘的关键不是“多写文档”，而是防止“意图”和“现实”混在一起。

## 4. 罗盘的核心循环

完整循环是：

```text
survey 选靶
  ↓
baseline 建当前真相
  ↓
cut 选一刀并写计划
  ↓
implement 实施
  ↓
sync 回写真相
  ↓
audit 需要时体检
```

但日常不一定每次都跑完整流程。

熟悉项目里，通常是：

```text
读 baseline → cut → implement → sync
```

陌生或失控项目里，才先：

```text
survey → 选第一个 baseline 靶子
```

小 bug、小样式、一次性脚本，不需要上罗盘。

## 5. 新项目接入后长什么样

新项目默认使用 v2 目录：

```text
docs/compass/
├── index.md                 # 用户查看入口，罗盘仪表盘
├── workflow.md              # 本项目内的罗盘说明
├── baselines/               # 当前真相，不能随便过期
│   └── _template.md
├── cuts/                    # 进行中的切口计划
│   ├── _template.md
│   └── archive/             # 已完成切口，历史参考
├── surveys/                 # 选靶图，日期快照
└── audits/                  # 审计报告，日期快照

scripts/compass/
├── compass-index.mjs        # 刷新 index.md
├── baseline-freshness.mjs   # 查一个模块是否漂移
└── baseline-drift-check.mjs # 查所有模块是否漂移
```

注意：`init-compass.mjs` 是 Skill 自带的初始化器，运行路径在 Skill 目录里；它负责把运行期脚本复制进项目的 `scripts/compass/`。

旧项目也兼容 legacy 布局：

```text
docs/能力基线/
docs/superpowers/plans/
.claude/scripts/
```

脚本会优先识别新布局，也能识别旧布局。

## 6. 用户从哪里看

用户入口是：

```text
docs/compass/index.md
```

它是一个罗盘仪表盘，会列出：

- 当前有哪些模块 baseline
- 每个 baseline 最后什么时候核对
- 每个 baseline 对应哪个 code-anchor
- 哪些 baseline 有 drift
- 有没有进行中的 cut
- 有多少历史 survey、audit、archive

刷新它：

```bash
node scripts/compass/compass-index.mjs --write
```

旧布局项目刷新：

```bash
node .claude/scripts/compass-index.mjs --write
```

用户平时不需要翻完整目录。先看 index，再点进具体 baseline 或 cut。

## 7. 哪些文件必须新鲜，哪些文件允许过期

罗盘不是要求所有文档永远最新。它明确区分“活文档”和“历史快照”。

### 必须新鲜：baselines

`baselines/` 记录当前真相。

如果代码变了，但 baseline 没更新，那就是 drift，是问题。

所以 baseline 要靠 `/sync` 和 drift 脚本维护。

### 应该推进或归档：cuts

`cuts/` 记录正在做的一刀。

它不应该长期躺在那不动。一个 cut 要么继续推进，要么取消，要么完成后归档。

### 允许自然过期：archive / surveys / audits

这些是历史快照：

- `cuts/archive/`：当时的实施意图
- `surveys/`：某一天的项目地图
- `audits/`：某个时刻的审计报告

它们过期是正常的，因为它们本来就是历史记录。

关键是目录名和文件名要让人一眼知道：这是快照，不是当前真相。

## 8. 第一次怎么初始化

在目标项目根目录运行：

```bash
node /Users/gy/.codex/skills/compass-workflow/scripts/init-compass.mjs
```

也可以从任意目录显式指定目标项目：

```bash
node /Users/gy/.codex/skills/compass-workflow/scripts/init-compass.mjs --root /path/to/project
```

它会自动做这些事：

- 创建 `docs/compass/` 目录结构
- 创建 `docs/compass/index.md`
- 创建 baseline 和 cut 模板
- 创建 `docs/compass/workflow.md`
- 复制脚本到 `scripts/compass/`
- 创建或更新 `AGENTS.md` 里的罗盘规则
- 默认不碰 `CLAUDE.md`

如果项目想沿用旧布局：

```bash
node /Users/gy/.codex/skills/compass-workflow/scripts/init-compass.mjs --legacy-layout
```

如果项目没有 `CLAUDE.md`，并且你想创建一个只引用 `AGENTS.md` 的 Claude 入口：

```bash
node /Users/gy/.codex/skills/compass-workflow/scripts/init-compass.mjs --claude-link
```

初始化之后，不要立刻给所有模块建 baseline。罗盘是触发式的：

> 要动哪个复杂模块，才给哪个模块建 baseline。

如果项目很陌生或已经失控，先做 survey。

## 9. 为什么初始化要写 AGENTS.md

Skill 是“能力”，`AGENTS.md` 是“项目规则”。

只安装 Skill，agent 只是知道自己会罗盘。但它不一定知道这个项目强制使用罗盘。

所以初始化会把项目级规则写进 `AGENTS.md`：

- 改复杂已有模块前先读 baseline
- 跨多文件 / contract / 数据模型 / 路由改动前先 cut
- 改完必须 sync
- baseline 或 cut 变化后刷新 index
- audit 时跑 freshness
- 用户问整体健康度时跑 drift-check

这样新 agent 进项目时，即使没主动想起 Skill，也能从项目规则里知道怎么做。

## 10. 五个动作怎么用

### survey：项目乱时，先决定第一刀打哪

适合：

- 陌生项目
- 失控项目
- 自己也记不清的老项目

它只做广浅扫描：

- 有哪些模块
- 哪些目录最近改动多
- 哪些文件很大
- 哪些地方没测试
- 哪些计划反复推翻
- 哪些模块最黑盒

输出是一张选靶图。

注意：survey 不深挖、不建一堆 baseline、不直接提重构方案。

### baseline：给模块建立当前真相

适合：

- 准备改一个已有复杂模块
- 对模块现状没底
- 历史 plan 很多但不知道哪个还能信

baseline 要写：

- 模块干什么
- 对外入口是什么
- 当前行为契约是什么
- 意图和现实有哪些差距
- 数据模型是什么
- 历史决策有哪些
- 技术债和脆弱点有哪些

baseline 最重要的是“当前真实状态”，不是愿望。

### cut：从 baseline 里挑一刀

适合：

- 跨多文件改造
- 改 contract
- 改数据模型
- 改路由
- 重构复杂模块

cut 要做：

- 读取 baseline
- 从差距和技术债里列候选切口
- 让用户确认选哪一刀
- 写清楚这次做什么
- 写清楚这次不做什么
- 写验收清单

cut 只能读 baseline，不能顺手改 baseline。

### sync：改完后把现实写回去

适合：

- 一刀实施完成后
- baseline 描述的行为发生变化后
- cut 完成准备归档时

sync 要做：

- 更新 baseline 的行为契约
- 更新当前真实状态
- 标记已解决的差距
- 更新数据模型和历史决策
- 记录新技术债
- 归档 cut
- 刷新 index

没有 sync，baseline 会慢慢变成假地图。

### audit：信任前先体检

适合：

- 新对话准备信任某个 baseline
- 怀疑 baseline 过期
- 用户问“这个模块现在可信吗”

audit 是只读动作。

它要：

- 读 baseline
- 跑 `baseline-freshness.mjs <module>`
- 核对 baseline 断言和代码是否一致
- 报告一致、存疑、已漂移

audit 不改代码，也不改 baseline。

## 11. 脚本是谁用，什么时候用

脚本主要给 AI agent 用，用户不需要天天手动操作。

| 脚本 | 干嘛 | 谁用 | 什么时候 |
|---|---|---|---|
| `init-compass.mjs` | 初始化罗盘环境 | 用户或 AI | 项目第一次接入罗盘 |
| `compass-index.mjs` | 刷新仪表盘 | 主要 AI | baseline / cut / sync 后 |
| `baseline-freshness.mjs` | 查一个模块是否漂移 | 主要 AI | audit 某个模块时 |
| `baseline-drift-check.mjs` | 查所有模块是否漂移 | 用户或 AI | 问整体健康度时 |

v2 布局：

```bash
node scripts/compass/compass-index.mjs --write
node scripts/compass/baseline-freshness.mjs <module>
node scripts/compass/baseline-drift-check.mjs
```

legacy 布局：

```bash
node .claude/scripts/compass-index.mjs --write
node .claude/scripts/baseline-freshness.mjs <module>
node .claude/scripts/baseline-drift-check.mjs
```

规则：

- 初始化后，刷新 index。
- baseline 或 cut 文件变化后，刷新 index。
- `/audit` 时，先跑单模块 freshness。
- 用户问整体健康度、哪些 drift、哪些 baseline 过期时，跑全局 drift-check。
- 普通小 bug、小样式、一次性脚本，不跑罗盘脚本。

## 12. 一次真实使用会是什么样

### 场景 A：我准备改一个已有复杂模块

你说：

```text
用罗盘给图片生成建 baseline
```

AI 会：

1. 读代码和历史文档
2. 写 `docs/compass/baselines/图片生成.md`
3. 刷新 `docs/compass/index.md`
4. 告诉你最关键的现实差距

然后你说：

```text
用罗盘 cut 图片生成，切口是接通真图预览
```

AI 会：

1. 只读 baseline
2. 列候选切口
3. 写 cut plan
4. 等你确认范围

实施完成后：

```text
/sync 图片生成
```

AI 会更新 baseline，归档 cut，刷新 index。

### 场景 B：我打开项目，不知道哪些 baseline 还能信

你说：

```text
用罗盘检查整体健康度
```

AI 会跑：

```bash
node scripts/compass/baseline-drift-check.mjs
```

然后告诉你哪些模块 fresh，哪些模块 drift。

### 场景 C：我只想修一个按钮样式

这种不用罗盘。

直接改，按项目普通规则验证即可。

## 13. 什么时候不要用罗盘

这些情况不要上流程：

- 小 bug
- 单组件样式
- 补类型
- 小测试
- 一次性脚本
- 明确且低风险的小改

罗盘适合：

- 已有复杂模块
- 跨多文件改造
- 改 contract / 数据模型 / 路由
- 重构
- 模块已经有黑盒感
- 项目长到人和 AI 都开始记不清

## 14. Skill 和项目文件的边界

Compass Skill 负责：

- 教 AI 怎么使用罗盘
- 初始化项目环境
- 提供模板和脚本
- 指导 survey / baseline / cut / sync / audit

项目仓库负责：

- 保存真实 baseline
- 保存真实 cut
- 保存项目自己的 `AGENTS.md` 规则
- 保存历史 survey / audit / archive

一句话：

> Skill 是罗盘引擎，仓库里的 `docs/compass/` 才是地图。

## 15. 怎么和 Codex、Claude Code、Superpowers 搭配

这是新手最容易迷糊的地方：罗盘和 Superpowers 看起来都像“先写文档再写代码”。如果不划边界，就会变成好几份 spec、好几份 plan、一堆没人敢删的历史文档。

罗盘的建议是：**日常默认只用罗盘 + Superpowers。OpenSpec 先不加入默认流程。**

原因很简单：

- Claude Code 里 Superpowers 已经能完成头脑风暴、design spec、implementation plan。
- 罗盘已经能完成当前真相、切口、回写、漂移检查。
- 再默认加入 OpenSpec，会多一层 proposal/spec/archive，心智负担会上升。

所以现在推荐：

```text
罗盘 = 现实管理
Superpowers = 想法到计划
OpenSpec = 未来可选的正式规范治理，不默认启用
```

### 15.1 两层主线

| 层 | 解决的问题 | 对应工具 |
|---|---|---|
| 现实层 | 这个模块现在真实是什么？ | 罗盘 baseline / audit / sync |
| 设计/计划层 | 想法怎么聊清楚，实施怎么拆步骤？ | Superpowers brainstorming / spec / writing-plans |
| 切口层 | 这次先做哪一刀，边界和验收是什么？ | 罗盘 cut |

一句话：

```text
罗盘管“现在是什么”和“改完后更新地图”，Superpowers 管“想做什么”和“怎么实施”。
```

更具体：

- **罗盘 baseline**：现在是什么。只能写当前真相。
- **Superpowers brainstorming/spec**：把模糊想法聊清楚，形成设计 spec。
- **Superpowers writing-plans**：把已确认的 spec 写成详细实施 plan。
- **罗盘 cut**：从 baseline 的差距和债务里挑“一刀”，限制范围，防止 AI 扩大改造。
- **罗盘 sync**：实施后把现实写回 baseline。
- **OpenSpec**：暂不作为默认流程，只在未来需要正式 contract/spec governance 时考虑。

### 15.2 最重要的防混原则

1. **Baseline 不能写未来目标。**
   Superpowers spec 可以写“要变成什么”，baseline 只能写“现在是什么”。

2. **Superpowers spec 和罗盘 baseline 不要互相复制。**
   Superpowers spec 是目标设计，baseline 是当前真相。baseline 可以引用历史 spec，但不能把 spec 里的未来目标当现实写进去。

3. **Cut 不等于完整大 plan。**
   Cut 是“一刀”的边界控制。它可以引用 Superpowers plan，也可以自己就是一个小 plan，但它的核心是范围和验收，不是把所有未来规划写完。

4. **Sync 是罗盘独有的命门。**
   无论前面是否用了 Superpowers，代码落地后都要 sync baseline。否则当前真相会漂移。

### 15.3 先用这张决策表

| 当前任务 | 推荐做法 |
|---|---|
| 小 bug / 小样式 / 一次性脚本 | 直接做，不用罗盘、Superpowers |
| 准备改复杂已有模块，但不知道现状 | 罗盘 baseline |
| 项目很陌生，不知道第一刀打哪 | 罗盘 survey |
| 从 baseline 里挑一个小重构 / 小修复切口 | 罗盘 cut |
| 模糊的新功能想法，需要聊清楚 | Superpowers brainstorming |
| 已有 spec，需要详细实施步骤 | Superpowers writing-plans |
| 改 API contract / 数据模型 / 跨模块行为 | baseline + Superpowers spec/plan + cut |
| 做完一刀，代码现实变了 | 罗盘 sync |
| 不确定 baseline 能不能信 | 罗盘 audit |
| 想看整体健康度 | compass-index / baseline-drift-check |

### 15.4 推荐路径 A：小改动

```text
直接改
  ↓
按项目规则做轻量验证
```

不要上流程。罗盘不是用来管所有小事的。

### 15.5 推荐路径 B：已有复杂模块改造

适合重构、补链路、修历史黑盒。

```text
读/建 baseline，确认当前现实
  ↓
cut 挑一刀，写清楚做和不做
  ↓
用户确认范围
  ↓
实施
  ↓
sync 回写 baseline
  ↓
刷新 index
```

如果 cut 很小，罗盘 cut 自己就够。  
如果 cut 很大，或需要很多任务拆分，可以让 Superpowers writing-plans 接管详细计划。

### 15.6 推荐路径 C：模糊新功能

适合“我想做一个 XXX，但还没想清楚”。

```text
Superpowers brainstorming，把想法聊清楚
  ↓
生成 design spec
  ↓
如果涉及已有模块，读/建 baseline 对齐当前现实
  ↓
Superpowers writing-plans 或罗盘 cut 拆实施
  ↓
实施
  ↓
sync 相关 baseline
```

这里 Superpowers 很有价值，因为它擅长把模糊想法变成可执行设计。

罗盘不要替代头脑风暴，它只负责让设计不要脱离当前代码现实。

### 15.7 推荐路径 D：接口 / 数据模型 / 跨模块行为变化

适合 API、数据模型、contract、跨模块行为变化。

```text
读/建 baseline，知道当前现实
  ↓
Superpowers brainstorming/spec 写目标设计
  ↓
Superpowers writing-plans 或罗盘 cut 拆第一刀
  ↓
实施
  ↓
sync 回写 baseline
  ↓
刷新 index
```

这里先不用 OpenSpec。Superpowers spec 已经能表达目标设计，罗盘 baseline 能保证它不脱离当前现实。

只有当你开始遇到这些情况时，再考虑接入 OpenSpec：

- 多人或多个 agent 并行改同一组 contract。
- API / 数据模型变更非常频繁，需要正式 proposal / approval / archive。
- Superpowers spec 太自由，不够结构化。
- 需要跨仓库共享长期规范。
- 需要把“规范变更”当成独立治理对象。

在那之前，默认组合保持简单：

```text
罗盘 + Superpowers
```

### 15.8 在 Codex 里怎么用

Codex 里主要通过 Skill 使用罗盘。

你可以这样说：

```text
用 $compass-workflow 初始化这个项目
```

```text
用 $compass-workflow 给图片生成建 baseline
```

```text
用 $compass-workflow cut 图片生成，切口是接通真图预览
```

```text
用 $compass-workflow audit 图片生成
```

如果项目已经初始化过，Codex 进项目后还会读 `AGENTS.md`。所以真正的优先级是：

```text
项目 AGENTS.md > 项目已有 docs/compass/ 规则 > Compass Skill 通用规则
```

Codex 当前不一定安装了 Superpowers。没安装时也没关系：

- 罗盘照样能工作。
- Superpowers 产物可以当普通文档读取。
- OpenSpec 不是默认流程，不需要主动引入。

### 15.9 在 Claude Code 里怎么用

Claude Code 里通常有两类入口：

```text
Superpowers skills:
brainstorming → specs → writing-plans → executing-plans

罗盘 commands:
/survey
/baseline <模块>
/cut <模块> <切口>
/sync <模块>
/audit <模块>
```

Claude Code 还经常通过 `CLAUDE.md` 读取项目规则。推荐做法是：

```md
@AGENTS.md
```

不要把罗盘规则复制两份到 `CLAUDE.md` 和 `AGENTS.md`，否则以后一定漂移。

推荐分工：

- `AGENTS.md`：项目规则唯一来源。
- `CLAUDE.md`：只引用 `AGENTS.md`。
- `.claude/commands/`：Claude Code 的罗盘快捷命令入口。
- Superpowers 插件：头脑风暴、写 spec、写 plan、执行 plan。
- `docs/compass/`：罗盘真实资料。

如果 Claude Code 已经用 Superpowers 写了 spec/plan，罗盘应该引用它们，不要复制一份。

## 16. 最重要的三条规则

1. Baseline 只写当前真相，不写愿望。
2. Cut 只读 baseline，不提前改真相。
3. Sync 把改完后的现实写回 baseline。

只要这三条守住，罗盘就不会变成另一堆会过期的 plan。

## 17. 新人最短上手路径

如果你第一次用罗盘，按这个顺序来：

1. 初始化项目：

```bash
node /Users/gy/.codex/skills/compass-workflow/scripts/init-compass.mjs
```

2. 打开：

```text
docs/compass/index.md
```

3. 如果项目陌生：

```text
用罗盘 survey 这个项目
```

4. 如果已经知道要改哪个模块：

```text
用罗盘给 <模块> 建 baseline
```

5. 准备实施前：

```text
用罗盘 cut <模块>，切口是 <主题>
```

6. 做完后：

```text
/sync <模块>
```

这就是最小闭环。
