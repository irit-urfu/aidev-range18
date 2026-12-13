import { spawnSync } from "node:child_process";

const files = process.argv.slice(2);
const result = spawnSync(process.execPath, [
  "--test",
  "--test-reporter=spec",
  ...(files.length ? files : ["tests/integration/*.test.ts"]),
], { stdio: "inherit" });

if (result.error) {
  throw result.error;
}
process.exitCode = result.status ?? 1;
