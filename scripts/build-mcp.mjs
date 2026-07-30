import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entryPoint = resolve(repoRoot, "plugins/compass-workflow/mcp/src/server.mjs");
const outfile = resolve(repoRoot, "plugins/compass-workflow/mcp/dist/server.mjs");

await mkdir(dirname(outfile), { recursive: true });
await build({
  entryPoints: [entryPoint],
  outfile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  packages: "bundle",
  minify: true,
  sourcemap: false,
  legalComments: "none",
});

const bundle = await readFile(outfile, "utf8");
await writeFile(
  outfile,
  `${bundle.replace(/[ \t]+$/gm, "").trimEnd()}\n`,
  "utf8",
);
