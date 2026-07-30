# 项目身份模块

## 目标

稳定回答：

> 当前目录属于哪个罗盘项目？

## 职责

- 发现 Git root 和 common dir；
- 归一化 Git remote；
- 生成稳定 `projectId`；
- 处理 worktree 和项目移动；
- 维护项目注册表和已知路径；
- 报告无法安全处理的身份歧义。

## 输入与输出

```text
resolve_project(cwd)
→ projectId
→ displayName
→ identity kind/fingerprint
→ knownRoots
→ ambiguity
```

## 身份优先级

```text
归一化 Git remote
> Git common-dir + root commit
> canonical realpath
```

远端中的用户名、令牌、query 和 fragment 不得进入 registry。

## 非目标

- 不读取记忆和基线；
- 不负责召回；
- 不自动合并存在歧义的无远端仓库；
- 不依赖 MCP 和 Skill。

## 上游复用

优先复核 Engram 的 remote 归一化、project/topic key 和项目隔离测试。能移植的纯函数和测试直接移植，无法复用的部分只实现路径与格式适配。

## 契约级验收

- 同一远端的不同路径得到同一项目 ID；
- SSH 与 HTTPS 等价形式正确归一；
- 不同远端不合并；
- worktree 与主工作树归属一致；
- 凭据不进入 registry；
- 无 remote 移动产生歧义时不自动猜测。
