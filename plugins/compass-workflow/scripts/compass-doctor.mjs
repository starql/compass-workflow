#!/usr/bin/env node
import { CompassService } from "../core/service.mjs";

const args = process.argv.slice(2);
const value = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const result = await new CompassService().run("doctor", {
  cwd: value("--cwd"),
  repairLocks: args.includes("--repair-locks"),
});
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
if (!result.ok) process.exitCode = 1;
