# 罗盘工作流参考

## 核心模型

大多数 AI 编码工作流只记录意图：plan、spec、任务列表。罗盘增加了一层持久的**当前实现状态**，让下一个 agent 能知道一个模块现在实际在做什么。

产物：

- **首页**：`docs/compass/index.md`，人类阅读入口和仪表盘
- **基线**：`docs/compass/baselines/<模块>.md`，模块当前实现状态
- **切片 plan**：`docs/compass/cuts/<日期>-<模块>-<主题>.md`，一次可控变更切片的范围、非范围、步骤和验收
- **已归档切片**：完成的 plan 移入 `docs/compass/cuts/archive/`
- **模块扫描报告**：`docs/compass/surveys/<日期>-模块扫描.md`，项目结构和风险信号快照
- **审计报告**：`docs/compass/audits/`，用户要保存时落盘；否则在对话中交付

已有项目可能使用 legacy 布局 `docs/能力基线/` 和 `docs/superpowers/plans/`。若项目 `AGENTS.md` 已定义布局，以它为准。

## 基线有效性与过期状态

不是所有罗盘文件都需要保持最新：

- `baselines/`：当前实现状态。过期是问题；需要 sync 或 audit。小 bug、小样式等未改变基线断言的改动不算过期。
- `cuts/`：进行中的切片 plan。应持续推进或归档/取消
- `cuts/archive/`：历史意图。允许过期
- `surveys/`：日期快照。允许过期
- `audits/`：日期验证快照。允许过期

刷新仪表盘：通过罗盘 skill 触发 `compass-index.mjs --write`。

检查基线是否足够具体、可审计：通过罗盘 skill 触发 `compass-baseline-lint.mjs`。

这个检查只验证结构质量：元数据、占位符、核心章节、行为契约句式、`[可测]` 标记和 `baseline-paths` 是否存在；不替代人工/agent 对代码真相的审计。

## 生命周期

1. **Survey**：陌生项目的模块扫描。识别模块、入口、维护风险信号、测试、churn，建议第一份 baseline。对已有基线的模块，必须先读基线元数据（`verified-at`、`code-anchor`）再判断，不能凭目录扫描或记忆做优先级判断。
2. **Baseline**：读代码和实际配置/数据，写当前实现状态而非期望设计
3. **Slice / Cut**：以基线差距和技术债为输入，划出一个可控变更切片，写带 do/not-do 边界的 plan
4. **实施**：按确认的 plan 改代码
5. **Sync**：改变基线断言后更新基线，归档 plan；细节小改可跳过或延迟同步
6. **Audit**：定期或在信任基线前，验证断言与代码的一致性，并从锚点计算文档漂移

## 基线结构

使用以下核心节：

1. 模块定位
2. 对外能力
3. 行为契约
4. 当前实现状态与差距
5. 数据模型
6. 历史决策
7. 技术债 / 脆弱点

具体节数以项目本地模板为准。不变的是：行为、实现差距、数据模型、决策、技术债都必须显式记录。

## 元数据

每个基线顶部应包含机器可读元数据：

```md
<!-- baseline-id: listing-generation -->
<!-- baseline-paths: backend/src/services/listing-generation, frontend/src/views/listings -->
<!-- verified-at: 2026-06-09 -->
<!-- code-anchor: abc1234 -->
```

- `baseline-id`：稳定标识，跨文件引用用
- `baseline-paths`：基线管辖的源码路径前缀
- `verified-at`：最后核对日期
- `code-anchor`：基线描述的代码 commit hash。纯文档修正时写 `none` 并说明依据

## 提交规则

推荐两次 commit：

1. 代码 commit：只含源码和生成物，不含基线文件
2. Sync commit：基线更新、plan 归档、相关 docs

基线的 `code-anchor` 指向代码 commit，不是 sync commit。

不是每次源码变化都需要 sync commit。只有改动改变基线断言时才同步：模块职责、接口 contract、数据模型、路由、权限、持久化、跨模块行为、核心流程、明确行为契约或维护判断。小 bug、小样式、文案、日志、测试补充、局部防御性修复或纯机械改名，若没有改变这些断言，可以跳过；需要保留痕迹时，延迟同步到切片完成、当天收尾或提交/发版前。

## 审计输出

逐条标：

- `✅ 一致`：代码支持基线断言
- `⚠️ 存疑`：代码/配置/数据无法确认断言，需产品判断或运行时证据
- `❌ 不一致`：代码与基线矛盾，附 file:line 证据

审计期间不要修改——除非用户显式从 audit 切换到 sync/基线 更新。
