# 数据、隐私与失败边界

## 本地目录

目标结构：

```text
~/.compass/
├── registry.json
├── settings.json
└── projects/
    └── <project-id>/
        ├── profile.json
        ├── baseline/
        ├── relations/
        ├── memories/
        ├── conflicts/
        └── derived/
            ├── views/
            └── documents/
                ├── manifest.json
                ├── project-overview.md
                └── modules/
```

## 数据原则

- MVP 使用 JSON 作为权威格式。
- 数据必须能被普通文本工具读取和导出。
- 派生索引不是事实来源，删除后可以重建。
- `derived/documents/` 只保存可重建 Markdown 与 manifest，不反向成为权威事实。
- 默认不向目标项目写入罗盘数据。
- 测试和验收使用临时 `COMPASS_HOME`。
- schema 变化必须有明确版本和兼容策略。

具体字段在 Phase 0 的数据契约中冻结，本文件只定义边界。

## 禁止保存

- API Key；
- GitHub token；
- AWS access key；
- PEM 私钥；
- Authorization header；
- Cookie；
- `.env` 中的密码、令牌和私钥；
- 完整聊天；
- 普通工具日志；
- 无明确必要性的个人信息。

## 敏感命中

- 拒绝写入；
- 返回稳定错误码；
- 不回显原始秘密；
- 不将被拒绝正文写入日志或诊断输出。

## 项目指令边界

- 不读取、创建或修改目标项目的 `AGENTS.md`、`CLAUDE.md`；
- 不以罗盘为由绕过项目权限；
- 罗盘数据不能覆盖当前用户指令和项目权威契约。

## 本地文件系统威胁边界

- 罗盘拒绝项目存储边界内预先存在的符号链接、绝对输出路径和 `..` 路径逃逸，并用项目状态锁与文档存储锁协调正常插件进程。
- `COMPASS_HOME` 被视为当前操作系统账户拥有的可信私有目录；罗盘不承诺隔离同一账户下、能在路径校验与写入之间恶意替换目录项的对抗进程。
- 若未来需要覆盖同账户对抗进程，必须引入支持目录句柄相对操作的原生 `openat`/`O_NOFOLLOW` 隔离或独立服务，这超出当前“Node.js 标准库、零运行时依赖”的产品边界。

## 失败开放

- 预期错误使用稳定错误码；
- 罗盘异常不阻塞普通开发；
- JSON 损坏不静默覆盖；
- 写入失败不破坏最后有效数据；
- 删除默认可审计；
- 派生视图损坏后可以从权威记录重建。

## 非功能要求

- 核心和 CLI 使用 Node.js 标准库。
- 分发后的 MCP 不要求用户安装 npm 依赖。
- 普通召回不扫描整个目标仓库。
- 平台适配器可以替换而不改变核心数据。
- 激活只加载轻量画像和相关认知。
