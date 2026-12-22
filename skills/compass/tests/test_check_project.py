"""用隔离项目验证接续入口、方案登记和只读边界。"""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


CHECKER = Path(__file__).resolve().parents[1] / "scripts" / "check_project.py"
STATUS = "交接/本周.md"
PLAN = "设计/方案.md"
ENTRY = f"[当前进度]({STATUS})"
LINK = f"[方案](../{PLAN}#范围)"
PRIVATE = "PRIVATE_BODY_9d2030"


class CheckerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / "项目"
        self.write("AGENTS.md", ENTRY)
        self.write(STATUS, PRIVATE + "\n" + LINK)
        self.write(PLAN, "# 范围\n" + PRIVATE)

    def write(self, name, body):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(body, encoding="utf-8")

    def snapshot(self):
        return {p: p.read_bytes() if p.is_file() else None
                for p in self.root.parent.rglob("*")}

    def check(self, *args, ok=True):
        before = self.snapshot()
        result = subprocess.run(
            [sys.executable, str(CHECKER), str(self.root), *args],
            cwd=self.root.parent, capture_output=True, text=True, timeout=10,
        )
        output = result.stdout + result.stderr
        self.assertEqual(before, self.snapshot())
        self.assertNotIn(PRIVATE, output)
        self.assertNotIn("Traceback", output)
        self.assertGreaterEqual(result.returncode, 0, output)
        self.assertEqual(result.returncode == 0, ok, output)

    def test_original_cli_and_explicit_scope(self):
        self.write("AGENTS.md", "# 项目说明")
        self.check()
        self.write("AGENTS.md", "[缺失](missing.md)")
        self.check(STATUS)
        self.check(ok=False)

    def test_handoff_requires_one_entry(self):
        self.write("项目活地图.md", "# 已完成")
        for entry, ok in [("# 项目说明", False), ("[项目活地图](项目活地图.md)", True),
                          (ENTRY + "\n[项目活地图](项目活地图.md)", False)]:
            with self.subTest(entry=entry):
                self.write("AGENTS.md", entry)
                self.check("--handoff", ok=ok)

    def test_relative_plan_fragment_and_read_only_script_lookup(self):
        self.write(STATUS, PRIVATE + "\n" + LINK + "\nnpm run check")
        self.write("package.json", '{"scripts":{"check":"touch SHOULD_NOT_EXIST"}}')
        self.check("--handoff")
        self.check("--handoff", "--plan", PLAN)

    def test_plan_must_be_linked_directly_from_progress(self):
        self.write("AGENTS.md", ENTRY + f"\n[方案]({PLAN})")
        self.write("交接/方案.md", LINK)
        for body in [PRIVATE, f"```md\n{LINK}\n```", "[同名文件](方案.md)"]:
            with self.subTest(body=body):
                self.write(STATUS, body)
                self.check("--handoff", "--plan", PLAN, ok=False)

    def test_hidden_or_image_links_are_not_handoffs(self):
        for hidden in ["<!-- " + LINK + " -->", "<!--\n" + LINK + "\n-->", "!" + LINK, "`" + LINK + "`"]:
            with self.subTest(hidden=hidden):
                self.write(STATUS, hidden)
                self.check("--plan", PLAN, ok=False)
        self.write(STATUS, LINK)
        self.write("AGENTS.md", "<!-- " + ENTRY + " -->")
        self.check("--handoff", ok=False)
        self.write("AGENTS.md", "<!-- [进度](old.md) -->\n" + ENTRY)
        self.check("--plan", PLAN)

    def test_same_document_and_explicit_scope(self):
        self.check("--plan", STATUS)
        self.write(PLAN, "  ")
        self.check("--plan", PLAN, ok=False)
        self.write("AGENTS.md", "# 缺少明确入口")
        self.check(STATUS, "--handoff", ok=False)

    def test_empty_or_broken_progress_document(self):
        for body in [" \n\t", PRIVATE + "\n" + LINK + "\n[证据](缺失.md)"]:
            with self.subTest(body=body):
                self.write(STATUS, body)
                self.check("--handoff", ok=False)

    def test_existing_files_outside_project_are_rejected(self):
        self.write("../外部.md", PRIVATE)
        (self.root / "跳转.md").symlink_to("../外部.md")
        for target in ["../外部.md", "跳转.md"]:
            with self.subTest(target=target):
                self.write("AGENTS.md", f"[当前进度]({target})")
                self.check("--handoff", ok=False)
                self.write("AGENTS.md", ENTRY)
                self.write(STATUS, f"[资料](../{target})")
                self.check("--handoff", ok=False)


if __name__ == "__main__":
    unittest.main()
