import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const pluginRoot = join(repoRoot, "plugins", "compass-workflow");

export async function createFixture(t, files = {}) {
  const fixtureRoot = await mkdtemp(join(tmpdir(), "compass-v1-"));
  const projectRoot = join(fixtureRoot, "project");
  const compassHome = join(fixtureRoot, "compass-home");
  await mkdir(projectRoot, { recursive: true });
  await mkdir(compassHome, { recursive: true });

  const sourceFiles = {
    "src/entry.mjs": [
      'import { authenticate } from "./service.mjs";',
      "export const login = (credentials) => authenticate(credentials);",
      "",
    ].join("\n"),
    "src/service.mjs": [
      "export function authenticate(credentials) {",
      "  return Boolean(credentials?.token);",
      "}",
      "",
    ].join("\n"),
    ...files,
  };
  for (const [relativePath, content] of Object.entries(sourceFiles)) {
    await writeProjectFile(projectRoot, relativePath, content);
  }

  execFileSync("git", ["init", "-q"], { cwd: projectRoot });
  execFileSync("git", ["config", "user.email", "compass-test@example.com"], { cwd: projectRoot });
  execFileSync("git", ["config", "user.name", "Compass Test"], { cwd: projectRoot });
  execFileSync("git", ["add", "."], { cwd: projectRoot });
  execFileSync("git", ["commit", "-qm", "test: 初始化临时项目"], { cwd: projectRoot });

  t.after(async () => {
    await rm(fixtureRoot, { recursive: true, force: true });
  });

  return {
    fixtureRoot,
    projectRoot,
    compassHome,
    env: { ...process.env, COMPASS_HOME: compassHome },
    expectedProjectFiles: Object.keys(sourceFiles).sort(),
  };
}

export async function writeProjectFile(projectRoot, relativePath, content) {
  const path = join(projectRoot, relativePath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, "utf8");
}

export async function listProjectFiles(projectRoot) {
  const files = [];

  async function visit(dir, prefix = "") {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name === ".git") continue;
      const relativePath = join(prefix, entry.name);
      if (entry.isDirectory()) await visit(join(dir, entry.name), relativePath);
      else files.push(relativePath);
    }
  }

  await visit(projectRoot);
  return files.sort();
}

export async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

export function relationInput(overrides = {}) {
  return {
    title: "登录入口调用认证服务",
    content: "登录入口通过 authenticate 调用认证服务。",
    relationType: "calls",
    from: {
      key: "login-entry",
      label: "登录入口",
      module: "auth",
      path: "src/entry.mjs",
    },
    to: {
      key: "auth-service",
      label: "认证服务",
      module: "auth",
      path: "src/service.mjs",
    },
    scope: {
      modules: ["auth"],
      paths: ["src/entry.mjs", "src/service.mjs"],
    },
    evidence: [{ path: "src/entry.mjs" }],
    authority: "evidence-supported",
    lifecycle: "active",
    provenance: [{ type: "exploration", detail: "测试探查确认" }],
    ...overrides,
  };
}

export function baselineInput(overrides = {}) {
  return {
    title: "认证服务负责校验令牌",
    content: "auth 模块的认证服务负责校验登录令牌。",
    scope: {
      modules: ["auth"],
      paths: ["src/service.mjs"],
    },
    evidence: [{ path: "src/service.mjs" }],
    authority: "evidence-supported",
    lifecycle: "active",
    provenance: [{ type: "exploration", detail: "测试探查确认" }],
    ...overrides,
  };
}
