import { spawnSync } from "node:child_process";

const [engine, ...extra] = process.argv.slice(2);
const browsers = ["chromium", "firefox"];
if (extra.length || (engine && !browsers.includes(engine))) {
  console.error("Usage: npm run test:accessibility -- [chromium|firefox]");
  process.exit(1);
}

const commands = {
  win32: ["powershell.exe", "-NoProfile", "-File", "benchmark/nvda.ps1"],
  linux: ["xvfb-run", "-a", "-s", "-screen 0 1366x900x24", "dbus-run-session", "--", "bash", "benchmark/orca.sh"]
};
const command = commands[process.platform];
if (!command) {
  console.error("The screen-reader audit requires Windows with NVDA or Linux with Orca.");
  process.exit(1);
}

const [program, ...args] = command;
for (const browser of engine ? [engine] : browsers) {
  console.log("Screen-reader audit on " + process.platform + " with " + browser);
  const env = { ...process.env, SOLUI_SCREEN_BROWSER: browser };
  const result = spawnSync(program, args, { env, stdio: "inherit" });
  if (result.status !== 0) {
    console.error(browser + " audit failed: " + (result.error?.message ?? result.signal ?? result.status));
    process.exitCode = 1;
  }
}
