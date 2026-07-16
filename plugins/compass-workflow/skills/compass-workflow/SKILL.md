---
name: compass-workflow
description: 当用户提到罗盘、compass workflow、能力基线、baseline、切片、cut 时使用。用于长期 AI 编码项目的模块状态维护与变更管理。小 bug、纯改名、用户明确跳过时不加载。
metadata:
  short-description: 长期 AI 编码项目的模块基线 + 变更切片管理系统
  version: "2.1"
---

# 罗盘工作流

把「当前实现状态」和「计划意图」严格分开：先确认代码状态 → 划出边界清晰的变更切片 → 实施 → 同步回仓库。

- **基线 (baseline)**：模块当前实现状态，**代码是唯一依据**
- **切片 (cut)**：可控变更单元，记录范围、非范围、步骤和验收
- **规划目标 (goal)**：跨切片的长期追踪链（基线差距 → 切片序列 → 完成标准），允许搁置和过期
- **切片审阅 / 实施审阅**：轻量级子代理自动交叉验证，阻塞通过前不得继续
- **同步 (sync)**：改变基线断言时回写基线并归档切片 plan；小改可跳过或延迟
- **审计 (audit)**：只读核对基线与代码

## 默认执行原则（Agent 必须遵守）

1. 先想清楚再动手；先定边界；只改必要部分；优先简单方案；优先最小相关验证。
2. 不确定时先读基线或向用户确认，绝不靠猜。范围外问题只登记为后续切片。
3. 外部服务发布前做非敏感形状校验：不能只看配置存在，应检查 key/token 前缀、长度、占位符，不打印密钥，说明仅本地预检还是已实际连通。
4. 工作区干净 ≠ 提交边界干净。commit 前多主题未提交改动时，先按文件和主题列出，确认是否拆分。
5. 罗盘只管理目标仓库内的方案、基线和切片，不默认检索外部草稿。

## 语义入口速查

| 用户说 | Agent 动作 |
|--------|------------|
| 罗盘接入 | init / upgrade / doctor |
| 罗盘开工 | index --summary → 活跃目标 → 目标基线 → 推荐继续项，条件执行探查、建基线或切片 |
| 罗盘收工 | 看 diff → 判断同步 → 边界清楚且单主题则自动 commit → 汇报 sync/commit 状态 |
| 罗盘目标 | 创建/查看规划目标 |
| 用罗盘升级旧基线 | 先建升级切片，确认后再改基线 |
| 对话分析 | codex-thread-export --analyze-compass |

## Decision Tree（开工必读）

```
用户说「罗盘接入/升级/体检/补项目规则」 → init / upgrade / doctor / project-rules
用户说「罗盘开工」或要改复杂/跨模块    → 强制四步定向读取（见下）
有 active cut 且与本次模块相关         → 读 Current/Next 后推荐继续项
无可信基线且要改非平凡模块             → 先建基线
其他情况                               → 按「何时使用」判断；小改直接动手
```

### 罗盘开工四步定向读取（唯一全局读取路径）

1. **拿全局快照**：`node <skill-dir>/scripts/compass-index.mjs --summary`。只输出漂移基线、活跃切面和目标。这是开工唯一全局读取，不要再去逐个读 `baselines/` 或 `cuts/` 全文。
2. **读活跃目标**：若快照显示活跃目标且与本次模块相关，读目标文档全文展示进度。
3. **定位并读目标基线**：只读目标模块的基线全文。无可信基线且要改非平凡模块时才新建。
4. **给推荐继续项**：目标模块有 active cut 时读 `Current`/`Next`，给推荐继续项（可改选其他）。无 active cut 且验收未达成时建议创建下一个切片。

项目本地规则优先。与 `AGENTS.md` 冲突时以目标项目 `AGENTS.md` 为准。

## 何时使用（硬规则）

**必须使用**：
- 接手陌生/失控项目
- 修改复杂模块且不确定当前行为
- 变更跨文件、数据模型、接口、路由、权限、持久化或跨模块
- 商量了较大方案需要跨切片追踪

**禁止使用**（直接写代码，不要加载本 skill）：
- 小 bug、小样式、文案、日志、测试补充、局部防御修复
- 一次性脚本、纯机械改名
- 用户明确要求直接改且范围很小
- 仓库无长期维护价值

## 启动检查

检测布局，**不要**逐个读 `baselines/` 和 `cuts/` 全文：

- v2 标准：`AGENTS.md`、`docs/compass/index.md`、`docs/compass/baselines/`、`docs/compass/cuts/`、`docs/compass/goals/`
- legacy v2 兼容入口：`docs/能力基线/`、`.claude/commands/{survey,baseline,cut,sync,audit}.md`

若布局缺失，先提示用户运行 `init-compass.mjs`，绝不自行创建。

## 核心动作

### 探查 (survey)

陌生项目第 0 步，广浅扫描出模块报告和基线建议。对已有基线的模块必须先读基线元数据再判断。细节读 `references/workflow.md`。统计用 `compass-survey-stats.mjs`。

### 基线 (baseline)

以代码为依据写模块当前实现状态。更新时先读基线全文，做增量更新不覆盖无关内容。必须写入元数据：`baseline-id`、`baseline-paths`、`verified-at`、`code-anchor`。模板优先用 `docs/compass/baselines/_模板.md`，缺失时读 `references/templates.md`。

```bash
node <skill-dir>/scripts/compass-new-baseline.mjs --module <模块> --paths <源码路径>
```

交付时只高亮关键差距和需用户判断的问题，不顺手写重构 plan。

### 切片 (cut)

从基线差距或技术债划出变更切片，**只能读基线不能改基线**。优先用脚本：

```bash
node <skill-dir>/scripts/compass-new-cut.mjs --module <模块> --topic <主题>
```

plan 必须包含：`<!-- baseline-module: <模块> -->`、核心问题、做什么/不做什么、技术方案、任务拆分、进度、验收清单、回写基线。写完自动触发切片审阅，通过后再给用户确认。旧基线结构升级也必须先走切片，详细边界见 `references/workflow.md`。

### 审阅子代理

两个检查点共享框架。子代理从 `references/review-guide.md` 读取完整清单和报告格式；主 agent 处理结果。

**通用规则**：`subagent_type: "general-purpose"`, `model: "haiku"`。报告追加到 plan 文件 `## <审阅类型>` 段落，重审时覆盖。❌ → 修复后重审；⚠️>3 → 升级 Pro；基线标注高风险 → 直接 Pro。存在 ❌ 时不得跳过。

#### 切片审阅
**触发**：plan 写入后、用户确认前。子代理读取 plan + 基线 + AGENTS.md（只读项目规则章节）。

#### 实施审阅
**触发**：代码改完、同步前。子代理读取 plan + diff（优先 `git diff HEAD`，干净用 `git diff <base>..HEAD`，超 2000 行关注关键文件）。

### 实施切片

用户确认 plan 后动代码，**只做 plan 范围**。范围外问题登记为后续切片，不顺手扩大。

### 同步 (sync)

实施审阅通过后，判断是否改变基线断言。必须同步：改变模块职责、接口 contract、数据模型、路由、权限、持久化、跨模块行为、核心流程，或完成切片。

同步步骤：先读基线全文 → 对照 diff 和 plan 逐节增量更新 → 更新 `verified-at` 和 `code-anchor`（代码 commit 非 sync commit）→ plan 移入 `cuts/archive/` → 跑 `compass-index.mjs --write`。

小 bug、小样式、文案、日志、测试补充、局部防御修复等未改变基线断言的，可跳过或标记延迟同步。

关联规划目标（`goal-id`）的切片同步后检查目标验收标准：全部满足 → 提示宣告完成并归档目标；未满足且无 active cut → 建议创建下一个切片。

### 审计 (audit)

只读核对基线与代码。单模块 `baseline-freshness.mjs <模块>`，全局 `baseline-drift-check.mjs`。详细流程见 `references/workflow.md`。

### 规划目标 (goal)

跨切片长期追踪。一个模块可有多个目标，一个切片只关联一个目标。创建：`compass-new-goal.mjs --module <模块> --goal <目标名> --baseline <baseline-id>`。详细规则（生长式切片序列、完成门控）见 `references/workflow.md`。

## 收工强制汇报格式

每次「罗盘收工」必须输出：

```
sync 状态：已完成 / 不需要 / 需要后续处理
commit 状态：已提交 / 无需提交 / 需要确认
理由：...
后续动作：...
```

改变基线断言才同步；边界清楚且单一主题时自动 commit，否则先列出文件等用户确认。

## 脚本

`init-compass.mjs` / `compass-upgrade.mjs` 维护 `AGENTS.md` 的 `compass-agent-workflow` 标准区块（"罗盘自动调用流程"），写入语义入口、任务分级、罗盘边界、sync 判断、收工自动 commit 和 `sync 状态 / commit 状态 / 后续动作` 收尾汇报；项目事实规则保留在其他章节。若缺少 `## 项目规则`，初始化和升级会追加通用骨架且不覆盖已有项目规则；骨架含项目概览、常用命令、验证策略、外部服务与密钥、模块与基线映射、业务术语、禁止事项、提交与工作区。用户说"罗盘补项目规则"时运行 `compass-project-rules.mjs`，生成标注 `已验证`、`推断`、`待确认` 的候选事实，只更新自动候选区块。

全部脚本位于 `<skill-dir>/scripts/`：

| 场景 | 命令 |
|------|------|
| 开工快照 | `compass-index.mjs --summary` |
| 新建基线/切片/目标 | `compass-new-baseline.mjs` / `compass-new-cut.mjs` / `compass-new-goal.mjs` |
| 漂移/新鲜度 | `baseline-drift-check.mjs` / `baseline-freshness.mjs <模块>` |
| 强检查/质量/统计 | `baseline-guard.mjs --strict` / `compass-baseline-lint.mjs` / `compass-survey-stats.mjs` |
| 升级/体检/迁移 | `compass-upgrade.mjs` / `compass-doctor.mjs` / `compass-migrate-legacy.mjs` |
| 对话分析 | `codex-thread-export.mjs --analyze-compass` |

升级罗盘后建议新开会话；若旧会话仍显示旧版本，再重启 Codex。自动更新 Compass 插件只更新插件包本身，不会自动改写项目规则；刷新项目规则仍需 `compass-upgrade.mjs --root <project>`。

自然语言触发依赖 skill / agent prompt 遵守，没有独立确定性 router。用户可直接说"检查基线质量""baseline lint""可审计""审计基线"等触发对应脚本。若技能加载路径失效，不要暴露内部缓存路径；对用户说"已使用本地可用的罗盘能力继续处理"。

## Hook

Stop hook 调用 `baseline-guard.mjs`。非 strict 模式：单文件改动静默，≥2 个源文件改动 + 同批模块降频才提醒。提交/发版前强检查用 `--strict`（始终输出）。详细见 `references/workflow.md`。

## References（按需加载）

- `references/workflow.md`（`工作流.md`）：探查、基线、审计、规划目标、Hook 完整流程与提交规则
- `references/templates.md`：首页、基线、切片、规划目标模板
- `references/review-guide.md`：审阅子代理完整清单、报告格式与升级规则
- `references/migration-guide.md`：目标项目接入和 legacy 布局迁移
- 插件入门教程读仓库根目录 `README.md`
