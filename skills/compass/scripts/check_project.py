"""只读检查指定项目的协作文档，不运行项目代码。"""
import argparse
import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import unquote


DEFAULTS = ("AGENTS.md", "CLAUDE.md", "项目活地图.md", "docs/status.md", "关键决策.md", "docs/关键决策.md")
LINK = re.compile(r'\]\(\s*(?:<([^>]+)>|((?:[^()\s]|\([^()]*\))+))(?:\s+["\'][^)]*["\'])?\s*\)')
ENTRY = re.compile(r"(?<![!\\])\[(?:当前进度|项目活地图|进度)" + LINK.pattern)
PLAN_LINK = re.compile(r"(?<![!\\])\[[^\[\]]+" + LINK.pattern)
IMPORT = re.compile(r"^\s*@([^\s]*?AGENTS\.md)(?=\s|$)")
DATE = re.compile(r"\bkill[ -]?date\s*[:：]?\s*(\d{4}-\d{2}-\d{2})\b", re.I)
COMMAND = re.compile(
    r"^\s*(?:\$\s+)?(?:(?:npm|pnpm)\s+run\s+([\w.:@/-]+)|"
    r"pnpm\s+((?:test|build|check|lint|typecheck|dev|start|preview|smoke)(?::[\w.:-]+)?))(?=\s|$)"
)


def inside(root, base, name):
    """先验证软链接的最终目标，再读内容。"""
    if Path(name).is_absolute():
        raise ValueError
    path = base / name
    path.resolve().relative_to(root)
    return path


def link_path(match):
    return unquote(re.split(r"[?#]", match[1] or match[2], maxsplit=1)[0])


def markdown(root, base, name):
    path = inside(root, base, name)
    if path.suffix.lower() not in {".md", ".markdown"} or not path.is_file():
        raise ValueError
    text = path.read_text(encoding="utf-8-sig")
    if not text.strip():
        raise ValueError
    return path, text


def lines(text):
    """排除隐藏的历史链接和示例，保留原始行号。"""
    text = re.sub(r"<!--.*?(?:-->|\Z)", lambda m: "\n" * m[0].count("\n"), text, flags=re.S)
    fence = None
    for number, line in enumerate(text.splitlines(), 1):
        if fence:
            if fence.fullmatch(line.strip()):
                fence = None
            elif shell:
                yield number, "", [line]
            continue
        match = re.match(r"^\s*(`{3,}|~{3,})\s*(\S*)", line)
        if match:
            marker, lang = match.groups()
            fence = re.compile(marker[0] + "{%d,}" % len(marker))
            shell = lang in {"sh", "bash", "zsh", "shell", "console"}
            continue
        # 只认直接列出的命令，避免把正文中引用的别仓命令当作本仓脚本。
        direct = re.sub(r"^\s*(?:[-*+] |\d+[.)] )?", "", line)
        commands = [direct] + re.findall(r"(?:^|[|：:、，；]|运行|执行|使用)\s*`([^`]+)`", direct)
        yield number, re.sub(r"`[^`]*`", "", line), commands


def handoff_docs(root, plan):
    """只沿根规则的进度链接查一层，方案必须由进度文件直接引用。"""
    _, rules = markdown(root, root, "AGENTS.md")
    targets = {link_path(m) for _, line, _ in lines(rules) for m in ENTRY.finditer(line)}
    if len(targets) != 1:
        raise ValueError
    path, text = markdown(root, root, targets.pop())
    if path.samefile(root / "AGENTS.md"):
        raise ValueError
    docs = [str(path.relative_to(root))]
    if plan:
        expected, _ = markdown(root, root, plan)
        if not expected.samefile(path):
            links = (link_path(m) for _, line, _ in lines(text) for m in PLAN_LINK.finditer(line))
            if not any(inside(root, path.parent, name).resolve() == expected.resolve()
                       for name in links if name and not re.match(r"^(?:[a-zA-Z][\w+.-]*:|/)", name)):
                raise ValueError
            docs.append(plan)
    return docs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", metavar="项目根目录", type=Path)
    parser.add_argument("docs", metavar="相对文档路径", nargs="*")
    parser.add_argument("--handoff", action="store_true", help="核对根规则中唯一的进度入口及其文档")
    parser.add_argument("--plan", metavar="方案路径", help="核对进度文件直接链接的方案，路径相对项目根，隐含 --handoff")
    args = parser.parse_args()
    root = args.root.resolve()
    if not root.is_dir():
        parser.error("项目根目录不存在或不可访问")
    errors, notices, scripts = [], [], {}
    docs = links = imports = dates = 0
    today = date.today()
    required = {"AGENTS.md", *args.docs}
    selection = ["AGENTS.md", *(args.docs or DEFAULTS)]
    if args.handoff or args.plan is not None:
        try:
            if args.plan == "":
                raise ValueError
            extra = handoff_docs(root, args.plan)
            required.update(extra)
            selection.extend(extra)
            print(f"接续入口 {extra[0]}" + ("，已核对方案路径" if args.plan else ""))
        except (OSError, ValueError, RuntimeError):
            errors.append("请核对 AGENTS.md 是否唯一指向非空进度文档，指定方案须可读并由该文档直接链接")
    for name in dict.fromkeys(selection):
        try:
            path = inside(root, root, name)
            if name not in required and not path.exists() and not path.is_symlink():
                continue
            if args.docs and name not in args.docs and not (args.handoff or args.plan is not None):
                if not path.is_file():
                    raise ValueError
                continue  # 指定范围时，根入口只查存在性。
            path, text = markdown(root, root, name)
        except (OSError, ValueError, RuntimeError):
            errors.append(f"{name} 文档缺失、为空、不可读或越界")
            continue
        docs += 1
        print(f"检查 {name}")
        for number, line, commands in lines(text):
            at = f"{name}:{number}"
            for match in LINK.finditer(line):
                target = link_path(match)
                if not target or re.match(r"^(?:[a-zA-Z][\w+.-]*:|/)", target):
                    continue
                links += 1
                try:
                    if not inside(root, path.parent, target).exists():
                        raise ValueError
                except (OSError, ValueError, RuntimeError):
                    errors.append(f"{at} 本地链接缺失或越界")
            for target in IMPORT.findall(line):
                imports += 1
                try:
                    if not inside(root, path.parent, target).is_file():
                        raise ValueError
                except (OSError, ValueError, RuntimeError):
                    errors.append(f"{at} AGENTS.md 导入缺失或越界")
            for command in commands:
                for part in command.split("&&"):
                    match = COMMAND.match(part)
                    if not match:
                        break
                    scripts.setdefault(match[1] or match[2], at)
            for value in DATE.findall(line):
                dates += 1
                try:
                    days = (date.fromisoformat(value) - today).days
                except ValueError:
                    notices.append(f"{at} 复核日期无效")
                    continue
                if days <= 7:
                    state = "已逾期" if days < 0 else "即将到期"
                    notices.append(f"{at} {value} {state}，请复核，未执行删除")
    if scripts:
        try:
            pkg = inside(root, root, "package.json")
            if not pkg.is_file():
                raise ValueError
            entries = json.loads(pkg.read_text(encoding="utf-8-sig")).get("scripts", {})
            if not isinstance(entries, dict):
                raise ValueError
            for key, at in scripts.items():
                if not isinstance(entries.get(key), str) or not entries[key].strip():
                    errors.append(f"{at} 根 package.json 缺少有效脚本 {key}")
        except (OSError, ValueError, RuntimeError, AttributeError):
            errors.append("根 package.json 缺失、无效、不可读或越界，无法核对脚本")
    if not docs:
        errors.append("没有可检查的文档")
    for issue in errors:
        print("问题", issue)
    for item in notices:
        print("提醒", item)
    code = int(bool(errors))
    print(f"只读核对文档 {docs}，本地链接 {links}，导入 {imports}，根脚本名 {len(scripts)}，"
          f"复核日期 {dates}。问题 {len(errors)}，提醒 {len(notices)}，退出码 {code}。未运行命令或验证业务。")
    return code


if __name__ == "__main__":
    raise SystemExit(main())
