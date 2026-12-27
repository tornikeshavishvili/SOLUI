import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, firefox } from "playwright";
import { buildFile, serve } from "../dist/index.js";
import availability from "../examples/availability.api.mjs";
import { openDirectory } from "../examples/directory-store.mjs";

const [workspace] = process.argv.slice(2);
const nvda = process.platform === "win32" && process.env.SOLUI_NVDA_VERSION;
const orca = process.platform === "linux" && process.env.DISPLAY && process.env.DBUS_SESSION_BUS_ADDRESS;
if (!workspace || (!nvda && !orca)) {
  throw new Error("Run the audit in an isolated Linux desktop with Orca or a Windows desktop with NVDA.");
}
const engine = process.env.SOLUI_SCREEN_BROWSER ?? process.env.SOLUI_ORCA_BROWSER ?? "chromium";
if (engine !== "chromium" && engine !== "firefox") throw new Error("Select chromium or firefox for the screen-reader audit.");
const log = join(workspace, "speech.log");
const findings = [];
const controls = [];
const failures = [];
const screenReader = nvda ? "NVDA " + nvda : execFileSync("orca", ["--version"], { encoding: "utf8" }).trim();
const readLog = () => readFile(log, "utf8").catch(error => {
  if (error.code === "ENOENT") return "";
  throw error;
});
const speech = text => [...text.matchAll(nvda ? /^\s*Speaking (\[[^\r\n]+\])/gm : /SPEECH OUTPUT: '(.+?)'\s*(?:\{|$)/gm)]
  .map(match => match[1]);

async function settleSpeech() {
  let previous = (await readLog()).length;
  let quiet = 0;
  for (let retry = 0; retry < 24 && quiet < 4; retry++) {
    await delay(100);
    const current = (await readLog()).length;
    quiet = current === previous ? quiet + 1 : 0;
    previous = current;
  }
}

async function listen(check, expected, act, report = findings) {
  await settleSpeech();
  const before = (await readLog()).length;
  const browserEvidence = await act();
  let heard = [];
  let trace = "";
  for (let retry = 0; retry < (nvda ? 70 : 35); retry++) {
    trace = (await readLog()).slice(before);
    heard = speech(trace);
    if (heard.some(line => expected.test(line))) break;
    await delay(100);
  }
  const announced = heard.some(line => expected.test(line));
  const events = announced ? [] : trace.split("\n").map(line => line.trim()).filter(line =>
    /live region|liveregion|object:text-changed:insert|object:children-changed:add|object:state-changed:focused/i.test(line)
  ).slice(-24);
  report.push({ check, expected: expected.source, announced, heard: heard.slice(-12), ...(events.length && { events }),
    ...(typeof browserEvidence === "string" && { browserEvidence }) });
}

const browser = engine === "firefox"
  ? await firefox.launch({ headless: false })
  : await chromium.launch({ headless: false, args: ["--force-renderer-accessibility", "--disable-translate-trigger"] });
const directory = openDirectory(join(workspace, "directory.sqlite"));
const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, serviceWorkers: "block" });
const page = await context.newPage();
page.setDefaultTimeout(4000);
const element = id => page.locator('[data-solui="' + id + '"]');
const windowsInputPath = fileURLToPath(new URL("./nvda-input.ps1", import.meta.url));
function windowsInput(args) {
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", windowsInputPath, ...args], { timeout: 8000, windowsHide: true });
}
const key = nvda ? value => windowsInput(["-Key", value]) :
  value => execFileSync("xdotool", ["key", "--clearmodifiers", value], { timeout: 5000 });
let origin;
await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());

async function openPage(output, api, checks) {
  const { server, url } = await serve(output, 0, api);
  try {
    origin = new URL(url).origin;
    await page.goto(url);
    await page.bringToFront();
    if (nvda) windowsInput(["-Title", await page.title()]);
    else execFileSync("xdotool", ["search", "--onlyvisible", "--class", engine === "firefox" ? "firefox" : "chrom",
      "windowactivate", "--sync", "%1"], { timeout: 5000 });
    await page.waitForFunction(() => document.hasFocus());
    await page.locator("main:visible h1").waitFor();
    await checks();
  } finally {
    await page.goto("about:blank").catch(() => {});
    await new Promise(resolve => server.close(resolve));
  }
}

async function open(app, options, api, checks) {
  const output = join(workspace, app);
  try {
    await buildFile("examples/" + app + ".solui", output, options);
    await openPage(output, api, checks);
  } catch (error) {
    failures.push({ app, message: error.message });
  }
}

async function nativeStatusControl() {
  const output = join(workspace, "native-status");
  await mkdir(output);
  await writeFile(join(output, "index.html"), [
    '<!doctype html><html lang="en"><head><title>Live region reference</title></head>',
    '<body><main><h1>Live region reference</h1>',
    '<button type="button" data-target="implicit">Update implicit status</button>',
    '<p id="implicit" role="status" aria-atomic="true"></p>',
    '<button type="button" data-target="explicit">Update explicit status</button>',
    '<p id="explicit" role="status" aria-live="polite" aria-atomic="true"></p>',
    '</main><script type="module" src="/app.js"></script></body></html>',
  ].join("\n"));
  await writeFile(join(output, "app.js"), [
    'for (const button of document.querySelectorAll("button")) {',
    '  button.addEventListener("click", () => {',
    '    const id = button.dataset.target;',
    '    document.getElementById(id).textContent = id + " control updated.";',
    '  });',
    '}',
  ].join("\n"));
  await openPage(output, undefined, async () => {
    for (const mode of ["implicit", "explicit"]) {
      const button = page.getByRole("button", { name: "Update " + mode + " status" });
      const status = page.locator("#" + mode);
      const text = mode + " control updated.";
      await button.focus();
      await listen("Native " + mode + " status", new RegExp(mode + " control updated", "i"), async () => {
        key("Return");
        await status.getByText(text, { exact: true }).waitFor();
        assert.ok(await button.evaluate(node => document.activeElement === node));
        return status.ariaSnapshot();
      }, controls);
    }
  });
}

try {
  await nativeStatusControl().catch(error => failures.push({ app: "native-status", message: error.message }));
  await open("appointment", {}, undefined, async () => {
    await listen("Booking email label", /email address/i, () => element("email").focus());
    await element("receiptLink").focus();
    await listen("Booking route focus", nvda ? /confirmation/i : /main content confirmation/i, async () => {
      key("Return");
      await element("receipt").waitFor();
      assert.ok(await element("receipt").evaluate(node => node === document.activeElement));
    });
  });
  await open("workboard", { css: "examples/workboard.brand.css" }, undefined, async () => {
    await element("create").focus();
    await listen("Workboard dialog opening", /new project|project name/i, async () => {
      key("Return");
      await element("composer").waitFor();
    });
    await listen("Workboard restored trigger focus", /add project/i, async () => {
      key("Escape");
      if (nvda && await element("composer").isVisible()) {
        // NVDA may use the first Escape to return to browse mode.
        await delay(150);
        if (await element("composer").isVisible()) key("Escape");
      }
      await element("composer").waitFor({ state: "hidden" });
      assert.ok(await element("create").evaluate(node => node === document.activeElement));
    });
    key("Return");
    await element("composer").waitFor();
    await element("name").fill("Accessibility fixture");
    await element("owner").fill("Sample owner");
    await element("submitProject").focus();
    await listen("Workboard save status", /project added/i, async () => {
      key("Return");
      await element("composer").waitFor({ state: "hidden" });
      await element("update").getByText("Project added").waitFor();
      return element("update").ariaSnapshot();
    });
  });
  await open("availability", { host: "examples/availability.host.js" }, availability, async () => {
    assert.equal(await page.locator("html").getAttribute("lang"), "ar");
    await listen("Arabic date label", /تاريخ الاستشارة/u, async () => {
      await element("requested").focus();
      return element("requested").ariaSnapshot();
    });
    await element("requested").fill("2026-01-15");
    await element("lookupButton").focus();
    await listen("Arabic out-of-range status", /التاريخ خارج نطاق الحجز/u, async () => {
      key("Return");
      await element("result").getByText("التاريخ خارج نطاق الحجز. اختر يومًا آخر.").waitFor();
      return element("result").ariaSnapshot();
    });
    await element("requested").fill("2030-01-15");
    await element("lookupButton").focus();
    await listen("Arabic success status", /يتوفر موعد واحد/u, async () => {
      key("Return");
      await element("result").getByText("يتوفر موعد واحد.").waitFor();
      return element("result").ariaSnapshot();
    });
  });
  await open("directory", { host: "examples/directory.host.js" }, directory.handler, async () => {
    await listen("Directory search label", /name or team/i, () => element("query").focus());
    await element("query").fill("a");
    await element("submit").focus();
    await listen("Directory invalid search status", /enter at least two letters/i, async () => {
      key("Return");
      await element("searchStatus").getByText("Enter at least two letters and try again.").waitFor();
      return element("searchStatus").ariaSnapshot();
    });
    await element("query").fill("Unmatched programme");
    await element("submit").focus();
    await listen("Directory empty search status", /no teammates found/i, async () => {
      key("Return");
      await element("searchStatus").getByText("No teammates found.").waitFor();
      return element("searchStatus").ariaSnapshot();
    });
  });
} finally {
  const result = { platform: process.platform, engine, browser: browser.version(), screenReader, controls, findings, failures };
  await writeFile(join(workspace, "findings.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  directory.close();
}
assert.deepEqual([...failures.map(item => item.app), ...[...controls, ...findings].filter(item => !item.announced).map(item => item.check)], [],
  "The screen reader must announce the native controls and every audited release label, focus transition and status.");
