import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

// On macOS, idle display sleep lets the OS suspend the browser test process.
// Playwright timers then expire minutes later and a healthy test looks hung.
// Keep the display and system awake for the duration of the browser suite.
const args = process.argv.slice(2);
const cli = resolve(import.meta.dirname, "../node_modules/@playwright/test/cli.js");
if (!existsSync(cli)) {
  console.error("Playwright is not installed. Run npm install first.");
  process.exit(1);
}

const commandArgs = [cli, "test", ...args];
const result = process.platform === "darwin"
  ? spawnSync("caffeinate", ["-dimsu", process.execPath, ...commandArgs], { stdio: "inherit" })
  : spawnSync(process.execPath, commandArgs, { stdio: "inherit" });
if (result.error) {
  console.error(`Unable to start Playwright: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
